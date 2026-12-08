-- =============================================================================
-- v1.36.5: Correção 403 kyc_self_approval_forbidden para Estabelecimentos PJ,
--          Toggles Entrega/Retirada para Colaborador,
--          Vínculo Multi-Estabelecimento & Turno Online do Entregador,
--          e Designação / Troca / Cancelamento Bilateral de Entrega por Pedido
-- Migration 100% idempotente (HML & PROD)
-- =============================================================================

-- 1. Trigger antifraude KYC em prestador_pizza / prestador_adega:
--    Mantém 100% do bloqueio de auto-aprovação para contas PF diretas,
--    liberando estritamente quando a variável local de transação
--    ubt.allow_estab_operational_provision = '1' estiver ativa (setada somente por
--    ensure_establishment_operational_profile após validação de vínculo).
CREATE OR REPLACE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at := now();

  IF COALESCE(current_setting('ubt.allow_estab_operational_provision', true), '') = '1' THEN
    RETURN NEW;
  END IF;

  -- Usuário comum autenticado nunca pode auto-aprovar seu kyc_status
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' AND NEW.kyc_status <> 'pending' THEN
      RAISE EXCEPTION 'kyc_self_approval_forbidden: Status KYC inicial deve ser pending.'
        USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
      RAISE EXCEPTION 'kyc_self_approval_forbidden: Alteração de status KYC é exclusiva de administradores.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Auto-provisionamento operacional PJ com set_config local seguro
CREATE OR REPLACE FUNCTION public.ensure_establishment_operational_profile(
  p_estabelecimento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_est public.estabelecimentos%ROWTYPE;
  v_owner_id uuid;
  v_cat text;
  v_seeded integer := 0;
  v_total integer := 0;
  v_pizza_row public.prestador_pizza%ROWTYPE;
  v_adega_row public.prestador_adega%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.is_establishment_member(p_estabelecimento_id)
    OR public.is_admin()
    OR v_email = 'fepasantander@gmail.com'
  ) THEN
    RAISE EXCEPTION 'permission_denied: Acesso restrito aos membros deste estabelecimento ou Administradores UBT.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_est
  FROM public.estabelecimentos
  WHERE id = p_estabelecimento_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_owner_id := v_est.owner_user_id;
  IF v_owner_id IS NULL THEN
    SELECT em.user_id INTO v_owner_id
    FROM public.estabelecimento_memberships em
    WHERE em.estabelecimento_id = p_estabelecimento_id
      AND em.ativo = true
    ORDER BY CASE em.role
      WHEN 'gestao' THEN 1
      WHEN 'gerencia' THEN 2
      WHEN 'colaborador' THEN 3
      ELSE 4
    END
    LIMIT 1;
  END IF;
  IF v_owner_id IS NULL THEN
    v_owner_id := v_caller;
  END IF;

  IF v_est.owner_user_id IS NULL AND v_owner_id IS NOT NULL THEN
    UPDATE public.estabelecimentos
    SET owner_user_id = v_owner_id, updated_at = now()
    WHERE id = p_estabelecimento_id;
  END IF;

  v_cat := lower(trim(coalesce(v_est.categoria_principal, '')));

  -- Libera estritamente nesta transação a criação/sincronia do perfil operacional PJ
  PERFORM set_config('ubt.allow_estab_operational_provision', '1', true);

  IF v_cat IN ('pizzas', 'pizza', 'pizzaria') THEN
    INSERT INTO public.prestador_pizza (
      user_id,
      nome_fantasia,
      descricao,
      cnpj,
      inscricao_estadual,
      cep,
      rua,
      numero,
      bairro,
      cidade,
      estado,
      bairros_atendidos,
      horario_funcionamento,
      kyc_status,
      ativo,
      online,
      aceita_entrega,
      aceita_retirada,
      taxa_entrega,
      permite_meio_a_meio,
      tamanhos_ativos,
      tempo_medio_preparo_min
    )
    VALUES (
      v_owner_id,
      v_est.nome_fantasia,
      v_est.descricao,
      v_est.cnpj,
      v_est.inscricao_estadual,
      v_est.cep,
      v_est.rua,
      v_est.numero,
      v_est.bairro,
      COALESCE(NULLIF(trim(v_est.cidade), ''), 'Ubatuba'),
      COALESCE(NULLIF(trim(v_est.estado), ''), 'SP'),
      COALESCE(v_est.bairros_atendidos, '{}'::text[]),
      v_est.horario_funcionamento,
      CASE WHEN v_est.status = 'active' THEN 'approved' ELSE 'pending' END,
      (v_est.status = 'active'),
      COALESCE(v_est.aberto_para_pedidos, false),
      true,
      true,
      0,
      true,
      ARRAY['broto'::text, 'media'::text, 'grande'::text, 'familia'::text],
      40
    )
    ON CONFLICT (user_id) DO UPDATE SET
      nome_fantasia = COALESCE(NULLIF(trim(public.prestador_pizza.nome_fantasia), ''), EXCLUDED.nome_fantasia),
      updated_at = now()
    RETURNING * INTO v_pizza_row;

    INSERT INTO public.prestador_pizza_cardapio_config (
      prestador_id,
      item_id,
      preco_venda,
      ativo,
      em_estoque,
      precos_tamanhos,
      updated_at
    )
    SELECT
      v_owner_id,
      ci.id,
      COALESCE(ci.preco_sugerido, 0),
      COALESCE(ci.ativo_padrao, true),
      true,
      '{}'::jsonb,
      now()
    FROM public.pizza_catalogo_itens ci
    WHERE ci.prestador_id IS NULL
    ON CONFLICT (prestador_id, item_id) DO NOTHING;

    GET DIAGNOSTICS v_seeded = ROW_COUNT;

    SELECT count(*)::integer INTO v_total
    FROM public.prestador_pizza_cardapio_config
    WHERE prestador_id = v_owner_id;

    RETURN jsonb_build_object(
      'ok', true,
      'provisioned', true,
      'categoria', 'pizzas',
      'provider_user_id', v_owner_id,
      'seeded_items_count', v_seeded,
      'total_items_count', v_total,
      'config', to_jsonb(v_pizza_row)
    );
  END IF;

  IF v_cat IN ('adegas', 'adega') THEN
    INSERT INTO public.prestador_adega (
      user_id,
      nome_fantasia,
      descricao,
      cnpj,
      inscricao_estadual,
      cep,
      rua,
      numero,
      bairro,
      cidade,
      estado,
      bairros_atendidos,
      horario_funcionamento,
      kyc_status,
      ativo,
      online,
      aceita_entrega,
      aceita_retirada,
      taxa_entrega
    )
    VALUES (
      v_owner_id,
      v_est.nome_fantasia,
      v_est.descricao,
      v_est.cnpj,
      v_est.inscricao_estadual,
      v_est.cep,
      v_est.rua,
      v_est.numero,
      v_est.bairro,
      COALESCE(NULLIF(trim(v_est.cidade), ''), 'Ubatuba'),
      COALESCE(NULLIF(trim(v_est.estado), ''), 'SP'),
      COALESCE(v_est.bairros_atendidos, '{}'::text[]),
      v_est.horario_funcionamento,
      CASE WHEN v_est.status = 'active' THEN 'approved' ELSE 'pending' END,
      (v_est.status = 'active'),
      COALESCE(v_est.aberto_para_pedidos, false),
      true,
      true,
      0
    )
    ON CONFLICT (user_id) DO UPDATE SET
      nome_fantasia = COALESCE(NULLIF(trim(public.prestador_adega.nome_fantasia), ''), EXCLUDED.nome_fantasia),
      updated_at = now()
    RETURNING * INTO v_adega_row;

    INSERT INTO public.prestador_adega_cardapio_config (
      prestador_id,
      item_id,
      preco_venda,
      ativo,
      em_estoque,
      updated_at
    )
    SELECT
      v_owner_id,
      ci.id,
      COALESCE(ci.preco_sugerido, 0),
      COALESCE(ci.ativo_padrao, true),
      true,
      now()
    FROM public.adega_catalogo_itens ci
    WHERE ci.prestador_id IS NULL
    ON CONFLICT (prestador_id, item_id) DO NOTHING;

    GET DIAGNOSTICS v_seeded = ROW_COUNT;

    SELECT count(*)::integer INTO v_total
    FROM public.prestador_adega_cardapio_config
    WHERE prestador_id = v_owner_id;

    RETURN jsonb_build_object(
      'ok', true,
      'provisioned', true,
      'categoria', 'adegas',
      'provider_user_id', v_owner_id,
      'seeded_items_count', v_seeded,
      'total_items_count', v_total,
      'config', to_jsonb(v_adega_row)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'provisioned', false,
    'categoria', v_cat,
    'provider_user_id', v_owner_id,
    'seeded_items_count', 0,
    'total_items_count', 0
  );
END;
$function$;

-- 3. Configuração operacional editável:
--    - gestao / gerencia / is_admin(): todos os campos operacionais
--    - colaborador: EXCLUSIVAMENTE faz_entrega e faz_retirada (bloqueado nos demais com 42501)
--    - prestador (Entregador): bloqueado completamente (42501)
CREATE OR REPLACE FUNCTION public.establishment_update_operational_config(
  p_estabelecimento_id uuid,
  p_config jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_is_admin_or_manager boolean := false;
  v_is_colaborador boolean := false;
  v_provision jsonb;
  v_cat text;
  v_owner_id uuid;
  v_faz_entrega boolean;
  v_faz_retirada boolean;
  v_taxa_entrega numeric;
  v_meio_a_meio boolean;
  v_tamanhos text[];
  v_tempo_preparo integer;
  v_pizza_updated public.prestador_pizza%ROWTYPE;
  v_adega_updated public.prestador_adega%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  v_is_admin_or_manager :=
    public.is_admin()
    OR v_email = 'fepasantander@gmail.com'
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = v_caller
        AND em.ativo = true
        AND em.role IN ('gestao', 'gerencia')
    );

  IF NOT v_is_admin_or_manager THEN
    v_is_colaborador := EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = v_caller
        AND em.ativo = true
        AND em.role = 'colaborador'
    );
  END IF;

  IF NOT v_is_admin_or_manager AND NOT v_is_colaborador THEN
    RAISE EXCEPTION 'permission_denied: Apenas Gestor, Gerente ou Colaborador (modalidades) podem alterar configurações operacionais.'
      USING ERRCODE = '42501';
  END IF;

  -- Se for colaborador, bloqueia qualquer tentativa de alterar frete, meio a meio, tamanhos ou preparo
  IF v_is_colaborador AND NOT v_is_admin_or_manager THEN
    IF p_config ? 'taxa_entrega'
       OR p_config ? 'aceita_meio_a_meio'
       OR p_config ? 'permite_meio_a_meio'
       OR p_config ? 'tamanhos_ativos'
       OR p_config ? 'tempo_preparo_min'
       OR p_config ? 'tempo_medio_preparo_min' THEN
      RAISE EXCEPTION 'permission_denied: Colaboradores podem alterar apenas Entrega e Retirada no balcão.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Garante perfil operacional provisionado sem disparar kyc_self_approval_forbidden
  v_provision := public.ensure_establishment_operational_profile(p_estabelecimento_id);
  v_cat := coalesce(v_provision->>'categoria', '');
  v_owner_id := (v_provision->>'provider_user_id')::uuid;

  -- Mantém flag local ativa para o UPDATE subsequente
  PERFORM set_config('ubt.allow_estab_operational_provision', '1', true);

  IF p_config ? 'faz_entrega' THEN
    v_faz_entrega := (p_config->>'faz_entrega')::boolean;
  ELSIF p_config ? 'aceita_entrega' THEN
    v_faz_entrega := (p_config->>'aceita_entrega')::boolean;
  END IF;

  IF p_config ? 'faz_retirada' THEN
    v_faz_retirada := (p_config->>'faz_retirada')::boolean;
  ELSIF p_config ? 'aceita_retirada' THEN
    v_faz_retirada := (p_config->>'aceita_retirada')::boolean;
  END IF;

  IF v_is_admin_or_manager AND p_config ? 'taxa_entrega' AND NULLIF(trim(coalesce(p_config->>'taxa_entrega', '')), '') IS NOT NULL THEN
    v_taxa_entrega := GREATEST(0, (p_config->>'taxa_entrega')::numeric);
  END IF;

  IF v_cat = 'pizzas' THEN
    IF v_is_admin_or_manager THEN
      IF p_config ? 'aceita_meio_a_meio' THEN
        v_meio_a_meio := (p_config->>'aceita_meio_a_meio')::boolean;
      ELSIF p_config ? 'permite_meio_a_meio' THEN
        v_meio_a_meio := (p_config->>'permite_meio_a_meio')::boolean;
      END IF;

      IF p_config ? 'tamanhos_ativos' AND jsonb_typeof(p_config->'tamanhos_ativos') = 'array' THEN
        SELECT array_agg(DISTINCT val)
        INTO v_tamanhos
        FROM (
          SELECT lower(trim(t.val)) AS val
          FROM jsonb_array_elements_text(p_config->'tamanhos_ativos') AS t(val)
        ) sub
        WHERE val IN ('broto', 'media', 'grande', 'familia');

        IF v_tamanhos IS NULL OR array_length(v_tamanhos, 1) IS NULL THEN
          RAISE EXCEPTION 'invalid_tamanhos_ativos: Selecione pelo menos um tamanho válido.'
            USING ERRCODE = '22023';
        END IF;
      END IF;

      IF p_config ? 'tempo_preparo_min' AND NULLIF(trim(coalesce(p_config->>'tempo_preparo_min', '')), '') IS NOT NULL THEN
        v_tempo_preparo := LEAST(240, GREATEST(5, (p_config->>'tempo_preparo_min')::integer));
      ELSIF p_config ? 'tempo_medio_preparo_min' AND NULLIF(trim(coalesce(p_config->>'tempo_medio_preparo_min', '')), '') IS NOT NULL THEN
        v_tempo_preparo := LEAST(240, GREATEST(5, (p_config->>'tempo_medio_preparo_min')::integer));
      END IF;
    END IF;

    UPDATE public.prestador_pizza
    SET
      aceita_entrega = COALESCE(v_faz_entrega, aceita_entrega),
      aceita_retirada = COALESCE(v_faz_retirada, aceita_retirada),
      taxa_entrega = COALESCE(v_taxa_entrega, taxa_entrega),
      permite_meio_a_meio = COALESCE(v_meio_a_meio, permite_meio_a_meio),
      tamanhos_ativos = COALESCE(v_tamanhos, tamanhos_ativos),
      tempo_medio_preparo_min = COALESCE(v_tempo_preparo, tempo_medio_preparo_min),
      updated_at = now()
    WHERE user_id = v_owner_id
    RETURNING * INTO v_pizza_updated;

    RETURN jsonb_build_object(
      'ok', true,
      'categoria', 'pizzas',
      'config', to_jsonb(v_pizza_updated)
    );
  END IF;

  IF v_cat = 'adegas' THEN
    UPDATE public.prestador_adega
    SET
      aceita_entrega = COALESCE(v_faz_entrega, aceita_entrega),
      aceita_retirada = COALESCE(v_faz_retirada, aceita_retirada),
      taxa_entrega = COALESCE(v_taxa_entrega, taxa_entrega),
      updated_at = now()
    WHERE user_id = v_owner_id
    RETURNING * INTO v_adega_updated;

    RETURN jsonb_build_object(
      'ok', true,
      'categoria', 'adegas',
      'config', to_jsonb(v_adega_updated)
    );
  END IF;

  RAISE EXCEPTION 'unsupported_establishment_category: Configure primeiro o segmento do estabelecimento (Pizzas ou Adegas).'
    USING ERRCODE = '22023';
END;
$function$;

-- 4. Vínculo Multi-Estabelecimento & Turno Online do Entregador
CREATE TABLE IF NOT EXISTS public.estabelecimento_entregador_vinculos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estabelecimento_id uuid NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
  entregador_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  categoria text NOT NULL CHECK (categoria IN ('pizzas', 'adegas')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  is_online_shift boolean NOT NULL DEFAULT false,
  shift_started_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (estabelecimento_id, entregador_user_id)
);

CREATE INDEX IF NOT EXISTS idx_estab_entregador_vinculos_estab
  ON public.estabelecimento_entregador_vinculos (estabelecimento_id, status, is_online_shift);

CREATE INDEX IF NOT EXISTS idx_estab_entregador_vinculos_driver
  ON public.estabelecimento_entregador_vinculos (entregador_user_id, categoria, status);

ALTER TABLE public.estabelecimento_entregador_vinculos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS estab_entregador_vinculos_select ON public.estabelecimento_entregador_vinculos;
CREATE POLICY estab_entregador_vinculos_select
  ON public.estabelecimento_entregador_vinculos
  FOR SELECT
  TO authenticated
  USING (
    entregador_user_id = auth.uid()
    OR public.is_establishment_member(estabelecimento_id)
    OR public.is_admin()
  );

-- Helper interno: verifica se o chamador é equipe da loja (gestao, gerencia, colaborador ou is_admin())
CREATE OR REPLACE FUNCTION public.is_establishment_staff(p_estabelecimento_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(public.is_admin(), false)
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = auth.uid()
        AND em.ativo = true
        AND em.role IN ('gestao', 'gerencia', 'colaborador')
    );
$function$;

-- 4.1 Lista estabelecimentos disponíveis da categoria + status do vínculo do entregador logado
CREATE OR REPLACE FUNCTION public.entregador_list_available_establishments(
  p_categoria text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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

  SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.is_online_shift DESC, q.link_priority ASC, q.nome_fantasia ASC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      e.id AS estabelecimento_id,
      e.nome_fantasia,
      e.logo_url,
      e.bairro,
      e.cidade,
      e.status AS estabelecimento_status,
      e.aberto_para_pedidos,
      v.id AS vinculo_id,
      COALESCE(v.status, CASE WHEN em.id IS NOT NULL THEN 'approved' ELSE NULL END) AS vinculo_status,
      COALESCE(v.is_online_shift, false) AS is_online_shift,
      v.shift_started_at,
      CASE
        WHEN COALESCE(v.status, CASE WHEN em.id IS NOT NULL THEN 'approved' ELSE NULL END) = 'approved' THEN 1
        WHEN v.status = 'pending' THEN 2
        ELSE 3
      END AS link_priority
    FROM public.estabelecimentos e
    LEFT JOIN public.estabelecimento_entregador_vinculos v
      ON v.estabelecimento_id = e.id AND v.entregador_user_id = v_caller
    LEFT JOIN public.estabelecimento_memberships em
      ON em.estabelecimento_id = e.id AND em.user_id = v_caller AND em.ativo = true AND em.role = 'prestador'
    WHERE lower(coalesce(e.categoria_principal, '')) = v_cat
      AND (e.status IN ('active', 'pending') OR v.id IS NOT NULL OR em.id IS NOT NULL)
  ) q;

  RETURN v_rows;
END;
$function$;

-- 4.2 Entregador solicita vínculo a um estabelecimento (multi-loja)
CREATE OR REPLACE FUNCTION public.entregador_request_establishment_link(
  p_estabelecimento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_est public.estabelecimentos%ROWTYPE;
  v_cat text;
  v_row public.estabelecimento_entregador_vinculos%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_est FROM public.estabelecimentos WHERE id = p_estabelecimento_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_cat := lower(trim(coalesce(v_est.categoria_principal, '')));
  IF v_cat IN ('pizza', 'pizzaria') THEN v_cat := 'pizzas'; END IF;
  IF v_cat IN ('adega') THEN v_cat := 'adegas'; END IF;
  IF v_cat NOT IN ('pizzas', 'adegas') THEN
    RAISE EXCEPTION 'establishment_not_delivery_category' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.estabelecimento_entregador_vinculos (
    estabelecimento_id,
    entregador_user_id,
    categoria,
    status,
    is_online_shift,
    shift_started_at,
    updated_at
  )
  VALUES (
    p_estabelecimento_id,
    v_caller,
    v_cat,
    'pending',
    false,
    NULL,
    now()
  )
  ON CONFLICT (estabelecimento_id, entregador_user_id) DO UPDATE SET
    status = CASE
      WHEN public.estabelecimento_entregador_vinculos.status = 'approved' THEN 'approved'
      ELSE 'pending'
    END,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

-- 4.3 Equipe da loja lista vínculos pendentes e aprovados (com status Online agora)
CREATE OR REPLACE FUNCTION public.establishment_list_entregador_vinculos(
  p_estabelecimento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_rows jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_staff(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.status_order ASC, q.is_online_shift DESC, q.entregador_nome ASC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      v.id AS vinculo_id,
      v.estabelecimento_id,
      v.entregador_user_id,
      v.categoria,
      v.status,
      v.is_online_shift,
      v.shift_started_at,
      v.reviewed_at,
      v.created_at,
      COALESCE(
        NULLIF(trim(u.nome), ''),
        NULLIF(trim(p.name), ''),
        NULLIF(trim(u.email), ''),
        'Entregador'
      ) AS entregador_nome,
      COALESCE(NULLIF(trim(u.telefone), ''), NULLIF(trim(p.phone), ''), '') AS entregador_telefone,
      COALESCE(u.email, '') AS entregador_email,
      CASE v.status
        WHEN 'pending' THEN 1
        WHEN 'approved' THEN 2
        ELSE 3
      END AS status_order
    FROM public.estabelecimento_entregador_vinculos v
    LEFT JOIN public.usuarios u ON u.id = v.entregador_user_id
    LEFT JOIN public.profiles p ON p.id = v.entregador_user_id
    WHERE v.estabelecimento_id = p_estabelecimento_id
      AND v.status IN ('pending', 'approved')
  ) q;

  RETURN v_rows;
END;
$function$;

-- 4.4 Equipe da loja (gestao, gerencia, colaborador, is_admin) aprova/recusa/revoga vínculo
CREATE OR REPLACE FUNCTION public.establishment_review_entregador_link(
  p_vinculo_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_target public.estabelecimento_entregador_vinculos%ROWTYPE;
  v_norm_status text := lower(trim(coalesce(p_status, '')));
  v_updated public.estabelecimento_entregador_vinculos%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_norm_status NOT IN ('approved', 'rejected', 'revoked') THEN
    RAISE EXCEPTION 'invalid_status: Use approved, rejected ou revoked.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target
  FROM public.estabelecimento_entregador_vinculos
  WHERE id = p_vinculo_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'vinculo_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_establishment_staff(v_target.estabelecimento_id) THEN
    RAISE EXCEPTION 'permission_denied: Apenas Gestão, Gerência ou Colaboradores da loja podem aprovar ou recusar entregadores.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.estabelecimento_entregador_vinculos
  SET
    status = v_norm_status,
    is_online_shift = CASE WHEN v_norm_status = 'approved' THEN is_online_shift ELSE false END,
    shift_started_at = CASE WHEN v_norm_status = 'approved' THEN shift_started_at ELSE NULL END,
    reviewed_by = v_caller,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_vinculo_id
  RETURNING * INTO v_updated;

  RETURN to_jsonb(v_updated);
END;
$function$;

-- 4.5 Entregador declara turno Online em 1 estabelecimento aprovado (desliga automaticamente outras lojas)
CREATE OR REPLACE FUNCTION public.entregador_set_active_shift(
  p_estabelecimento_id uuid,
  p_online boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_vinculo public.estabelecimento_entregador_vinculos%ROWTYPE;
  v_est public.estabelecimentos%ROWTYPE;
  v_has_prestador_membership boolean := false;
  v_cat text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_vinculo
  FROM public.estabelecimento_entregador_vinculos
  WHERE estabelecimento_id = p_estabelecimento_id
    AND entregador_user_id = v_caller;

  -- Se o entregador foi vinculado diretamente via estabelecimento_memberships (role = 'prestador'),
  -- cria automaticamente o registro approved em estabelecimento_entregador_vinculos para manter fonte única.
  IF NOT FOUND THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = v_caller
        AND em.ativo = true
        AND em.role = 'prestador'
    ) INTO v_has_prestador_membership;

    IF v_has_prestador_membership THEN
      SELECT * INTO v_est FROM public.estabelecimentos WHERE id = p_estabelecimento_id;
      v_cat := lower(trim(coalesce(v_est.categoria_principal, 'pizzas')));
      IF v_cat IN ('pizza', 'pizzaria') THEN v_cat := 'pizzas'; END IF;
      IF v_cat IN ('adega') THEN v_cat := 'adegas'; END IF;
      IF v_cat NOT IN ('pizzas', 'adegas') THEN v_cat := 'pizzas'; END IF;

      INSERT INTO public.estabelecimento_entregador_vinculos (
        estabelecimento_id,
        entregador_user_id,
        categoria,
        status,
        is_online_shift,
        reviewed_at,
        updated_at
      )
      VALUES (p_estabelecimento_id, v_caller, v_cat, 'approved', false, now(), now())
      ON CONFLICT (estabelecimento_id, entregador_user_id) DO UPDATE SET
        status = 'approved',
        updated_at = now()
      RETURNING * INTO v_vinculo;
    ELSE
      RAISE EXCEPTION 'link_not_approved: Aguarde a aprovação da equipe deste estabelecimento para ficar online.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_vinculo.status <> 'approved' THEN
    RAISE EXCEPTION 'link_not_approved: Seu vínculo com este estabelecimento não está aprovado.'
      USING ERRCODE = '42501';
  END IF;

  IF p_online THEN
    -- Desliga automaticamente qualquer outro turno ativo deste entregador em outras lojas
    UPDATE public.estabelecimento_entregador_vinculos
    SET is_online_shift = false, shift_started_at = NULL, updated_at = now()
    WHERE entregador_user_id = v_caller
      AND estabelecimento_id <> p_estabelecimento_id
      AND is_online_shift = true;
  END IF;

  UPDATE public.estabelecimento_entregador_vinculos
  SET
    is_online_shift = p_online,
    shift_started_at = CASE WHEN p_online THEN now() ELSE NULL END,
    updated_at = now()
  WHERE id = v_vinculo.id
  RETURNING * INTO v_vinculo;

  RETURN to_jsonb(v_vinculo);
END;
$function$;

-- 5. Colunas de Designação, Troca e Cancelamento Bilateral em pizza_pedidos e adega_pedidos
ALTER TABLE public.pizza_pedidos
  ADD COLUMN IF NOT EXISTS entregador_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS entregador_nome text,
  ADD COLUMN IF NOT EXISTS entregador_assignment_status text NOT NULL DEFAULT 'unassigned',
  ADD COLUMN IF NOT EXISTS entregador_assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS entregador_frete_valor numeric(10,2);

ALTER TABLE public.adega_pedidos
  ADD COLUMN IF NOT EXISTS entregador_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS entregador_nome text,
  ADD COLUMN IF NOT EXISTS entregador_assignment_status text NOT NULL DEFAULT 'unassigned',
  ADD COLUMN IF NOT EXISTS entregador_assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS entregador_frete_valor numeric(10,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'pizza_pedidos_entregador_assignment_status_check'
      AND conrelid = 'public.pizza_pedidos'::regclass
  ) THEN
    ALTER TABLE public.pizza_pedidos
      ADD CONSTRAINT pizza_pedidos_entregador_assignment_status_check
      CHECK (entregador_assignment_status IN ('unassigned', 'assigned', 'in_route', 'delivered', 'cancelled_by_store', 'cancelled_by_driver'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'adega_pedidos_entregador_assignment_status_check'
      AND conrelid = 'public.adega_pedidos'::regclass
  ) THEN
    ALTER TABLE public.adega_pedidos
      ADD CONSTRAINT adega_pedidos_entregador_assignment_status_check
      CHECK (entregador_assignment_status IN ('unassigned', 'assigned', 'in_route', 'delivered', 'cancelled_by_store', 'cancelled_by_driver'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pizza_pedidos_entregador_active
  ON public.pizza_pedidos (entregador_user_id, entregador_assignment_status)
  WHERE entregador_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_adega_pedidos_entregador_active
  ON public.adega_pedidos (entregador_user_id, entregador_assignment_status)
  WHERE entregador_user_id IS NOT NULL;

-- 5.1 Designação ou troca de entregador em um pedido (gestao, gerencia, colaborador, is_admin)
CREATE OR REPLACE FUNCTION public.establishment_assign_order_entregador(
  p_categoria text,
  p_pedido_id uuid,
  p_entregador_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_prestador_id uuid;
  v_taxa numeric(10,2);
  v_estab_id uuid;
  v_driver_ok boolean := false;
  v_driver_nome text;
  v_pizza_upd public.pizza_pedidos%ROWTYPE;
  v_adega_upd public.adega_pedidos%ROWTYPE;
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
    SELECT prestador_id, COALESCE(taxa_entrega, 0) INTO v_prestador_id, v_taxa
    FROM public.pizza_pedidos WHERE id = p_pedido_id;
  ELSE
    SELECT prestador_id, COALESCE(taxa_entrega, 0) INTO v_prestador_id, v_taxa
    FROM public.adega_pedidos WHERE id = p_pedido_id;
  END IF;

  IF v_prestador_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT e.id INTO v_estab_id
  FROM public.estabelecimentos e
  WHERE e.owner_user_id = v_prestador_id
    AND lower(coalesce(e.categoria_principal, '')) = v_cat
  ORDER BY e.created_at ASC
  LIMIT 1;

  IF v_estab_id IS NULL THEN
    SELECT e.id INTO v_estab_id
    FROM public.estabelecimentos e
    WHERE e.owner_user_id = v_prestador_id
    ORDER BY e.created_at ASC
    LIMIT 1;
  END IF;

  IF v_estab_id IS NULL OR NOT public.is_establishment_staff(v_estab_id) THEN
    RAISE EXCEPTION 'permission_denied: Apenas Gestão, Gerência ou Colaboradores da loja podem designar entregadores.'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.estabelecimento_entregador_vinculos v
    WHERE v.estabelecimento_id = v_estab_id
      AND v.entregador_user_id = p_entregador_user_id
      AND v.status = 'approved'
      AND v.is_online_shift = true
  ) INTO v_driver_ok;

  IF NOT v_driver_ok THEN
    RAISE EXCEPTION 'driver_not_online_or_unapproved: O entregador precisa estar aprovado e com turno Online neste estabelecimento.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(p.name), ''), NULLIF(trim(u.email), ''), 'Entregador')
  INTO v_driver_nome
  FROM auth.users au
  LEFT JOIN public.usuarios u ON u.id = au.id
  LEFT JOIN public.profiles p ON p.id = au.id
  WHERE au.id = p_entregador_user_id;

  IF v_cat = 'pizzas' THEN
    UPDATE public.pizza_pedidos
    SET
      entregador_user_id = p_entregador_user_id,
      entregador_nome = COALESCE(v_driver_nome, 'Entregador'),
      entregador_assignment_status = 'assigned',
      entregador_assigned_at = now(),
      entregador_frete_valor = COALESCE(v_taxa, 0),
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_pizza_upd;

    RETURN to_jsonb(v_pizza_upd);
  ELSE
    UPDATE public.adega_pedidos
    SET
      entregador_user_id = p_entregador_user_id,
      entregador_nome = COALESCE(v_driver_nome, 'Entregador'),
      entregador_assignment_status = 'assigned',
      entregador_assigned_at = now(),
      entregador_frete_valor = COALESCE(v_taxa, 0),
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_adega_upd;

    RETURN to_jsonb(v_adega_upd);
  END IF;
END;
$function$;

-- 5.2 Cancelamento bilateral da designação de entrega (Loja OU Entregador designado)
CREATE OR REPLACE FUNCTION public.cancel_order_entregador_assignment(
  p_categoria text,
  p_pedido_id uuid,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_prestador_id uuid;
  v_assigned_driver uuid;
  v_estab_id uuid;
  v_is_staff boolean := false;
  v_is_driver boolean := false;
  v_next_status text;
  v_pizza_upd public.pizza_pedidos%ROWTYPE;
  v_adega_upd public.adega_pedidos%ROWTYPE;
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
    SELECT prestador_id, entregador_user_id INTO v_prestador_id, v_assigned_driver
    FROM public.pizza_pedidos WHERE id = p_pedido_id;
  ELSE
    SELECT prestador_id, entregador_user_id INTO v_prestador_id, v_assigned_driver
    FROM public.adega_pedidos WHERE id = p_pedido_id;
  END IF;

  IF v_prestador_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT e.id INTO v_estab_id
  FROM public.estabelecimentos e
  WHERE e.owner_user_id = v_prestador_id
  ORDER BY (lower(coalesce(e.categoria_principal, '')) = v_cat) DESC, e.created_at ASC
  LIMIT 1;

  v_is_driver := (v_assigned_driver IS NOT NULL AND v_assigned_driver = v_caller);
  v_is_staff := (v_estab_id IS NOT NULL AND public.is_establishment_staff(v_estab_id));

  IF NOT v_is_driver AND NOT v_is_staff THEN
    RAISE EXCEPTION 'permission_denied: Apenas a equipe da loja ou o entregador designado podem cancelar esta designação.'
      USING ERRCODE = '42501';
  END IF;

  v_next_status := CASE WHEN v_is_driver AND NOT v_is_staff THEN 'cancelled_by_driver' ELSE 'cancelled_by_store' END;

  IF v_cat = 'pizzas' THEN
    UPDATE public.pizza_pedidos
    SET
      entregador_user_id = NULL,
      entregador_nome = NULL,
      entregador_assignment_status = v_next_status,
      entregador_assigned_at = NULL,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_pizza_upd;

    RETURN jsonb_build_object('ok', true, 'motivo', p_motivo, 'pedido', to_jsonb(v_pizza_upd));
  ELSE
    UPDATE public.adega_pedidos
    SET
      entregador_user_id = NULL,
      entregador_nome = NULL,
      entregador_assignment_status = v_next_status,
      entregador_assigned_at = NULL,
      updated_at = now()
    WHERE id = p_pedido_id
    RETURNING * INTO v_adega_upd;

    RETURN jsonb_build_object('ok', true, 'motivo', p_motivo, 'pedido', to_jsonb(v_adega_upd));
  END IF;
END;
$function$;

-- 5.3 Entregador lista estritamente os pedidos designados a ele (assigned / in_route)
CREATE OR REPLACE FUNCTION public.entregador_list_my_assigned_orders(
  p_categoria text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;

-- 5.4 Entregador avança o status da entrega designada a ele ('in_route' | 'delivered')
CREATE OR REPLACE FUNCTION public.entregador_update_assigned_order_status(
  p_categoria text,
  p_pedido_id uuid,
  p_next_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_cat text := lower(trim(coalesce(p_categoria, '')));
  v_next text := lower(trim(coalesce(p_next_status, '')));
  v_order_status text;
  v_pizza_upd public.pizza_pedidos%ROWTYPE;
  v_adega_upd public.adega_pedidos%ROWTYPE;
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
    UPDATE public.pizza_pedidos
    SET
      entregador_assignment_status = v_next,
      status = v_order_status,
      updated_at = now()
    WHERE id = p_pedido_id
      AND entregador_user_id = v_caller
      AND entregador_assignment_status IN ('assigned', 'in_route')
    RETURNING * INTO v_pizza_upd;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'permission_denied_or_order_not_assigned' USING ERRCODE = '42501';
    END IF;
    RETURN to_jsonb(v_pizza_upd);
  ELSE
    UPDATE public.adega_pedidos
    SET
      entregador_assignment_status = v_next,
      status = v_order_status,
      updated_at = now()
    WHERE id = p_pedido_id
      AND entregador_user_id = v_caller
      AND entregador_assignment_status IN ('assigned', 'in_route')
    RETURNING * INTO v_adega_upd;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'permission_denied_or_order_not_assigned' USING ERRCODE = '42501';
    END IF;
    RETURN to_jsonb(v_adega_upd);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.is_establishment_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_establishment_staff(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.entregador_list_available_establishments(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_list_available_establishments(text) TO authenticated;

REVOKE ALL ON FUNCTION public.entregador_request_establishment_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_request_establishment_link(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.establishment_list_entregador_vinculos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.establishment_list_entregador_vinculos(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.establishment_review_entregador_link(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.establishment_review_entregador_link(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.entregador_set_active_shift(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_set_active_shift(uuid, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.establishment_assign_order_entregador(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.establishment_assign_order_entregador(text, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_order_entregador_assignment(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_order_entregador_assignment(text, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.entregador_list_my_assigned_orders(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_list_my_assigned_orders(text) TO authenticated;

REVOKE ALL ON FUNCTION public.entregador_update_assigned_order_status(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_update_assigned_order_status(text, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
