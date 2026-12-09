-- v1.39.1: Fix pagamentos_split_service_type_check (pizza/adega), Pizza promo groups, and 4-digit Delivery PIN anti-dispute
-- Applied EXCLUSIVELY to Homologação (xqujubbqcfqxkfczbidq) in v1.39.1.

-- 1. Fix pagamentos_split check constraint to allow 'pizza' and 'adega' (root cause of HTTP 503 split_reservation_failed)
ALTER TABLE public.pagamentos_split
  DROP CONSTRAINT IF EXISTS pagamentos_split_service_type_check;

ALTER TABLE public.pagamentos_split
  ADD CONSTRAINT pagamentos_split_service_type_check
  CHECK (
    service_type = ANY (
      ARRAY[
        'mototaxi'::text,
        'carro'::text,
        'diarista'::text,
        'ambulante'::text,
        'coco'::text,
        'pizza'::text,
        'adega'::text
      ]
    )
  );

-- 2. Promo groups, ordering, tags, and optional photo on prestador_pizza_cardapio_config
ALTER TABLE public.prestador_pizza_cardapio_config
  ADD COLUMN IF NOT EXISTS grupo_cardapio text NOT NULL DEFAULT 'Tradicionais',
  ADD COLUMN IF NOT EXISTS em_promocao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promo_badge text,
  ADD COLUMN IF NOT EXISTS ingredientes_tags text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS ordem_exibicao integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS foto_url text;

CREATE INDEX IF NOT EXISTS idx_pizza_cardapio_cfg_grupo_ordem
  ON public.prestador_pizza_cardapio_config (prestador_id, grupo_cardapio, ordem_exibicao);

-- 3. 4-digit Delivery PIN columns on pizza_pedidos & adega_pedidos
ALTER TABLE public.pizza_pedidos
  ADD COLUMN IF NOT EXISTS delivery_pin text,
  ADD COLUMN IF NOT EXISTS delivery_pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_pin_attempts integer NOT NULL DEFAULT 0;

ALTER TABLE public.adega_pedidos
  ADD COLUMN IF NOT EXISTS delivery_pin text,
  ADD COLUMN IF NOT EXISTS delivery_pin_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_pin_attempts integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.generate_delivery_pin_4digits()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT lpad((floor(random() * 10000))::int::text, 4, '0');
$$;

CREATE OR REPLACE FUNCTION public.trg_assign_delivery_pin_if_needed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF lower(coalesce(NEW.modalidade, 'entrega')) = 'entrega' THEN
    IF NEW.delivery_pin IS NULL OR NEW.delivery_pin !~ '^\d{4}$' THEN
      NEW.delivery_pin := public.generate_delivery_pin_4digits();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pizza_pedidos_assign_delivery_pin ON public.pizza_pedidos;
CREATE TRIGGER trg_pizza_pedidos_assign_delivery_pin
  BEFORE INSERT ON public.pizza_pedidos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_assign_delivery_pin_if_needed();

DROP TRIGGER IF EXISTS trg_adega_pedidos_assign_delivery_pin ON public.adega_pedidos;
CREATE TRIGGER trg_adega_pedidos_assign_delivery_pin
  BEFORE INSERT ON public.adega_pedidos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_assign_delivery_pin_if_needed();

-- Backfill open delivery orders without a PIN
UPDATE public.pizza_pedidos
SET delivery_pin = public.generate_delivery_pin_4digits()
WHERE lower(coalesce(modalidade, 'entrega')) = 'entrega'
  AND (delivery_pin IS NULL OR delivery_pin !~ '^\d{4}$')
  AND status NOT IN ('completed', 'cancelled');

UPDATE public.adega_pedidos
SET delivery_pin = public.generate_delivery_pin_4digits()
WHERE lower(coalesce(modalidade, 'entrega')) = 'entrega'
  AND (delivery_pin IS NULL OR delivery_pin !~ '^\d{4}$')
  AND status NOT IN ('completed', 'cancelled');

-- 4. Update entregador_list_my_assigned_orders: NEVER expose delivery_pin, return requires_delivery_pin boolean
CREATE OR REPLACE FUNCTION public.entregador_list_my_assigned_orders(p_categoria text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_rows jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_cat IN ('pizza', 'pizzaria') THEN v_cat := 'pizzas'; END IF;
  IF v_cat IN ('adega') THEN v_cat := 'adegas'; END IF;
  IF v_cat NOT IN ('pizzas', 'adegas') THEN
    RAISE EXCEPTION 'invalid_categoria' USING ERRCODE = '22023';
  END IF;

  IF v_cat = 'pizzas' THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.entregador_assigned_at DESC NULLS LAST, q.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT
        p.id,
        'pizzas'::text AS categoria,
        p.modalidade,
        (lower(coalesce(p.modalidade, 'entrega')) = 'entrega') AS requires_delivery_pin,
        COALESCE(p.delivery_pin_attempts, 0) AS delivery_pin_attempts,
        p.status,
        p.entregador_assignment_status,
        p.entregador_assigned_at,
        COALESCE(p.entregador_frete_valor, p.taxa_entrega, 0) AS entregador_frete_valor,
        p.endereco_entrega,
        p.delivery_lat,
        p.delivery_lng,
        p.observacoes,
        p.subtotal,
        p.taxa_entrega,
        p.total,
        p.created_at,
        COALESCE(e.nome_fantasia, pp.nome_fantasia, 'Pizzaria') AS estabelecimento_nome,
        COALESCE(pp.latitude, NULL) AS loja_lat,
        COALESCE(pp.longitude, NULL) AS loja_lng,
        TRIM(BOTH ', ' FROM CONCAT_WS(', ', COALESCE(e.rua, pp.rua), COALESCE(e.numero, pp.numero), COALESCE(e.bairro, pp.bairro), COALESCE(e.cidade, pp.cidade))) AS loja_endereco,
        (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', it.id,
            'tipo_item', it.tipo_item,
            'tamanho', it.tamanho,
            'is_meio_a_meio', it.is_meio_a_meio,
            'sabor_1_nome', it.sabor_1_nome,
            'sabor_2_nome', it.sabor_2_nome,
            'borda_nome', it.borda_nome,
            'quantidade', it.quantidade,
            'subtotal', it.subtotal
          ) ORDER BY it.created_at ASC), '[]'::jsonb)
          FROM public.pizza_pedido_itens it
          WHERE it.pedido_id = p.id
        ) AS itens
      FROM public.pizza_pedidos p
      LEFT JOIN public.prestador_pizza pp ON pp.user_id = p.prestador_id
      LEFT JOIN LATERAL (
        SELECT est.nome_fantasia, est.rua, est.numero, est.bairro, est.cidade
        FROM public.estabelecimentos est
        WHERE est.owner_user_id = p.prestador_id
        ORDER BY (lower(coalesce(est.categoria_principal, '')) = 'pizzas') DESC, est.created_at ASC
        LIMIT 1
      ) e ON true
      WHERE p.entregador_user_id = v_caller
        AND p.entregador_assignment_status IN ('assigned', 'in_route')
        AND p.status NOT IN ('cancelled', 'canceled', 'completed', 'delivered')
    ) q;
  ELSE
    SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.entregador_assigned_at DESC NULLS LAST, q.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT
        p.id,
        'adegas'::text AS categoria,
        p.modalidade,
        (lower(coalesce(p.modalidade, 'entrega')) = 'entrega') AS requires_delivery_pin,
        COALESCE(p.delivery_pin_attempts, 0) AS delivery_pin_attempts,
        p.status,
        p.entregador_assignment_status,
        p.entregador_assigned_at,
        COALESCE(p.entregador_frete_valor, p.taxa_entrega, 0) AS entregador_frete_valor,
        p.endereco_entrega,
        p.delivery_lat,
        p.delivery_lng,
        NULL::text AS observacoes,
        p.subtotal,
        p.taxa_entrega,
        p.total,
        p.created_at,
        COALESCE(e.nome_fantasia, pa.nome_fantasia, 'Adega') AS estabelecimento_nome,
        COALESCE(pa.latitude, NULL) AS loja_lat,
        COALESCE(pa.longitude, NULL) AS loja_lng,
        TRIM(BOTH ', ' FROM CONCAT_WS(', ', COALESCE(e.rua, pa.rua), COALESCE(e.numero, pa.numero), COALESCE(e.bairro, pa.bairro), COALESCE(e.cidade, pa.cidade))) AS loja_endereco,
        (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', it.id,
            'tipo_item', 'produto',
            'nome_snapshot', it.nome_snapshot,
            'marca_snapshot', it.marca_snapshot,
            'quantidade', it.quantidade,
            'subtotal', it.subtotal
          ) ORDER BY it.created_at ASC), '[]'::jsonb)
          FROM public.adega_pedido_itens it
          WHERE it.pedido_id = p.id
        ) AS itens
      FROM public.adega_pedidos p
      LEFT JOIN public.prestador_adega pa ON pa.user_id = p.prestador_id
      LEFT JOIN LATERAL (
        SELECT est.nome_fantasia, est.rua, est.numero, est.bairro, est.cidade
        FROM public.estabelecimentos est
        WHERE est.owner_user_id = p.prestador_id
        ORDER BY (lower(coalesce(est.categoria_principal, '')) = 'adegas') DESC, est.created_at ASC
        LIMIT 1
      ) e ON true
      WHERE p.entregador_user_id = v_caller
        AND p.entregador_assignment_status IN ('assigned', 'in_route')
        AND p.status NOT IN ('cancelled', 'canceled', 'completed', 'delivered')
    ) q;
  END IF;

  RETURN v_rows;
END;
$$;

-- 5. Update entregador_update_assigned_order_status with mandatory server-side 4-digit PIN validation on delivery
DROP FUNCTION IF EXISTS public.entregador_update_assigned_order_status(text, uuid, text);

CREATE OR REPLACE FUNCTION public.entregador_update_assigned_order_status(
  p_categoria text,
  p_pedido_id uuid,
  p_next_status text,
  p_delivery_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_next text := lower(trim(coalesce(p_next_status, '')));
  v_pin text := regexp_replace(coalesce(p_delivery_pin, ''), '\D', '', 'g');
  v_order_status text;
  v_pizza_cur public.pizza_pedidos%ROWTYPE;
  v_adega_cur public.adega_pedidos%ROWTYPE;
  v_pizza_upd public.pizza_pedidos%ROWTYPE;
  v_adega_upd public.adega_pedidos%ROWTYPE;
  v_attempts integer;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_cat IN ('pizza', 'pizzaria') THEN v_cat := 'pizzas'; END IF;
  IF v_cat IN ('adega') THEN v_cat := 'adegas'; END IF;
  IF v_cat NOT IN ('pizzas', 'adegas') THEN
    RAISE EXCEPTION 'invalid_categoria' USING ERRCODE = '22023';
  END IF;

  IF v_next NOT IN ('in_route', 'delivered') THEN
    RAISE EXCEPTION 'invalid_next_status: Use in_route ou delivered.' USING ERRCODE = '22023';
  END IF;

  v_order_status := CASE WHEN v_next = 'in_route' THEN 'out_for_delivery' ELSE 'completed' END;

  IF v_cat = 'pizzas' THEN
    SELECT * INTO v_pizza_cur
    FROM public.pizza_pedidos
    WHERE id = p_pedido_id
      AND entregador_user_id = v_caller
      AND entregador_assignment_status IN ('assigned', 'in_route')
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'permission_denied_or_order_not_assigned' USING ERRCODE = '42501';
    END IF;

    IF v_next = 'delivered' AND lower(coalesce(v_pizza_cur.modalidade, 'entrega')) = 'entrega' THEN
      IF length(v_pin) <> 4 OR v_pizza_cur.delivery_pin IS NULL OR v_pin <> v_pizza_cur.delivery_pin THEN
        UPDATE public.pizza_pedidos
        SET delivery_pin_attempts = COALESCE(delivery_pin_attempts, 0) + 1,
            updated_at = now()
        WHERE id = p_pedido_id
        RETURNING delivery_pin_attempts INTO v_attempts;

        RETURN jsonb_build_object(
          'ok', false,
          'error', 'invalid_delivery_pin',
          'message', 'Código PIN incorreto. Confirme os 4 dígitos com o cliente.',
          'delivery_pin_attempts', COALESCE(v_attempts, 1)
        );
      END IF;
    END IF;

    UPDATE public.pizza_pedidos
    SET
      entregador_assignment_status = v_next,
      status = v_order_status,
      delivery_pin_verified_at = CASE
        WHEN v_next = 'delivered' AND lower(coalesce(modalidade, 'entrega')) = 'entrega' THEN now()
        ELSE delivery_pin_verified_at
      END,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_pizza_upd;

    RETURN (to_jsonb(v_pizza_upd) - 'delivery_pin') || jsonb_build_object('ok', true);
  ELSE
    SELECT * INTO v_adega_cur
    FROM public.adega_pedidos
    WHERE id = p_pedido_id
      AND entregador_user_id = v_caller
      AND entregador_assignment_status IN ('assigned', 'in_route')
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'permission_denied_or_order_not_assigned' USING ERRCODE = '42501';
    END IF;

    IF v_next = 'delivered' AND lower(coalesce(v_adega_cur.modalidade, 'entrega')) = 'entrega' THEN
      IF length(v_pin) <> 4 OR v_adega_cur.delivery_pin IS NULL OR v_pin <> v_adega_cur.delivery_pin THEN
        UPDATE public.adega_pedidos
        SET delivery_pin_attempts = COALESCE(delivery_pin_attempts, 0) + 1,
            updated_at = now()
        WHERE id = p_pedido_id
        RETURNING delivery_pin_attempts INTO v_attempts;

        RETURN jsonb_build_object(
          'ok', false,
          'error', 'invalid_delivery_pin',
          'message', 'Código PIN incorreto. Confirme os 4 dígitos com o cliente.',
          'delivery_pin_attempts', COALESCE(v_attempts, 1)
        );
      END IF;
    END IF;

    UPDATE public.adega_pedidos
    SET
      entregador_assignment_status = v_next,
      status = v_order_status,
      delivery_pin_verified_at = CASE
        WHEN v_next = 'delivered' AND lower(coalesce(modalidade, 'entrega')) = 'entrega' THEN now()
        ELSE delivery_pin_verified_at
      END,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_adega_upd;

    RETURN (to_jsonb(v_adega_upd) - 'delivery_pin') || jsonb_build_object('ok', true);
  END IF;
END;
$$;

-- 6. RPC establishment_complete_delivery_with_pin for store own-delivery completion
CREATE OR REPLACE FUNCTION public.establishment_complete_delivery_with_pin(
  p_categoria text,
  p_pedido_id uuid,
  p_delivery_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_pin text := regexp_replace(coalesce(p_delivery_pin, ''), '\D', '', 'g');
  v_pizza_cur public.pizza_pedidos%ROWTYPE;
  v_adega_cur public.adega_pedidos%ROWTYPE;
  v_pizza_upd public.pizza_pedidos%ROWTYPE;
  v_adega_upd public.adega_pedidos%ROWTYPE;
  v_provider_id uuid;
  v_authorized boolean := false;
  v_attempts integer;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_cat IN ('pizza', 'pizzaria') THEN v_cat := 'pizzas'; END IF;
  IF v_cat IN ('adega') THEN v_cat := 'adegas'; END IF;
  IF v_cat NOT IN ('pizzas', 'adegas') THEN
    RAISE EXCEPTION 'invalid_categoria' USING ERRCODE = '22023';
  END IF;

  IF v_cat = 'pizzas' THEN
    SELECT * INTO v_pizza_cur
    FROM public.pizza_pedidos
    WHERE id = p_pedido_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
    END IF;
    v_provider_id := v_pizza_cur.prestador_id;
  ELSE
    SELECT * INTO v_adega_cur
    FROM public.adega_pedidos
    WHERE id = p_pedido_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
    END IF;
    v_provider_id := v_adega_cur.prestador_id;
  END IF;

  v_authorized :=
    public.is_admin()
    OR v_caller = v_provider_id
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimentos e
      JOIN public.estabelecimento_memberships m
        ON m.estabelecimento_id = e.id
       AND m.user_id = v_caller
       AND m.ativo = true
       AND m.role IN ('gestao', 'gerencia', 'colaborador')
      WHERE e.owner_user_id = v_provider_id
    );

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  IF v_cat = 'pizzas' THEN
    IF lower(coalesce(v_pizza_cur.modalidade, 'entrega')) = 'entrega' THEN
      IF length(v_pin) <> 4 OR v_pizza_cur.delivery_pin IS NULL OR v_pin <> v_pizza_cur.delivery_pin THEN
        UPDATE public.pizza_pedidos
        SET delivery_pin_attempts = COALESCE(delivery_pin_attempts, 0) + 1,
            updated_at = now()
        WHERE id = p_pedido_id
        RETURNING delivery_pin_attempts INTO v_attempts;

        RETURN jsonb_build_object(
          'ok', false,
          'error', 'invalid_delivery_pin',
          'message', 'Código PIN incorreto. Confirme os 4 dígitos com o cliente.',
          'delivery_pin_attempts', COALESCE(v_attempts, 1)
        );
      END IF;
    END IF;

    UPDATE public.pizza_pedidos
    SET
      status = 'completed',
      entregador_assignment_status = CASE
        WHEN entregador_user_id IS NOT NULL THEN 'delivered'
        ELSE entregador_assignment_status
      END,
      delivery_pin_verified_at = CASE
        WHEN lower(coalesce(modalidade, 'entrega')) = 'entrega' THEN now()
        ELSE delivery_pin_verified_at
      END,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_pizza_upd;

    RETURN (to_jsonb(v_pizza_upd) - 'delivery_pin') || jsonb_build_object('ok', true);
  ELSE
    IF lower(coalesce(v_adega_cur.modalidade, 'entrega')) = 'entrega' THEN
      IF length(v_pin) <> 4 OR v_adega_cur.delivery_pin IS NULL OR v_pin <> v_adega_cur.delivery_pin THEN
        UPDATE public.adega_pedidos
        SET delivery_pin_attempts = COALESCE(delivery_pin_attempts, 0) + 1,
            updated_at = now()
        WHERE id = p_pedido_id
        RETURNING delivery_pin_attempts INTO v_attempts;

        RETURN jsonb_build_object(
          'ok', false,
          'error', 'invalid_delivery_pin',
          'message', 'Código PIN incorreto. Confirme os 4 dígitos com o cliente.',
          'delivery_pin_attempts', COALESCE(v_attempts, 1)
        );
      END IF;
    END IF;

    UPDATE public.adega_pedidos
    SET
      status = 'completed',
      entregador_assignment_status = CASE
        WHEN entregador_user_id IS NOT NULL THEN 'delivered'
        ELSE entregador_assignment_status
      END,
      delivery_pin_verified_at = CASE
        WHEN lower(coalesce(modalidade, 'entrega')) = 'entrega' THEN now()
        ELSE delivery_pin_verified_at
      END,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_adega_upd;

    RETURN (to_jsonb(v_adega_upd) - 'delivery_pin') || jsonb_build_object('ok', true);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.entregador_list_my_assigned_orders(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_update_assigned_order_status(text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.establishment_complete_delivery_with_pin(text, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
