-- v1.39.6: Include pizza_pedidos & adega_pedidos in get_user_payment_history() and admin_list_financial_transactions()
-- 100% pure DDL/RPC (zero seed/test data — safe for both Homologação and Produção).

CREATE OR REPLACE FUNCTION public.get_user_payment_history()
 RETURNS TABLE(
   payment_id uuid,
   transaction_id text,
   payment_status text,
   service_id uuid,
   service_type text,
   total_amount numeric,
   provider_amount numeric,
   ubt_amount numeric,
   entity_amount numeric,
   prize_worker_amount numeric,
   prize_consumer_amount numeric,
   godparent_amount numeric,
   payment_route text,
   paid_at timestamp with time zone,
   participant_role text,
   origin jsonb,
   destination jsonb,
   distance_km numeric,
   duration_min integer,
   ride_type text,
   ride_status text,
   payment_method text
 )
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    ps.id AS payment_id,
    ps.transaction_id,
    ps.status AS payment_status,
    ps.service_id,
    ps.service_type,
    COALESCE(ps.charged_amount, ps.total_amount, 0)::numeric AS total_amount,
    COALESCE(ps.provider_amount, 0)::numeric AS provider_amount,
    COALESCE(ps.ubt_amount, 0)::numeric AS ubt_amount,
    COALESCE(ps.entity_amount, 0)::numeric AS entity_amount,
    COALESCE(ps.prize_worker_amount, 0)::numeric AS prize_worker_amount,
    COALESCE(ps.prize_consumer_amount, 0)::numeric AS prize_consumer_amount,
    COALESCE(ps.godparent_amount, 0)::numeric AS godparent_amount,
    ps.payment_route,
    COALESCE(ps.updated_at, ps.created_at) AS paid_at,
    CASE
      WHEN public.is_current_usuario(
        COALESCE(mc.prestador_id, cc.prestador_id, ped.prestador_id, da.diarista_id, pp.prestador_id, ap.prestador_id, ps.provider_id)
      )
        THEN 'prestador'
      ELSE 'tomador'
    END AS participant_role,
    COALESCE(
      mc.origin,
      cc.origin,
      CASE
        WHEN ped.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(ped.prestador_snapshot->>'praia_referencia', ped.prestador_snapshot->>'nome_comercial', 'Ambulante UBT')
        )
        WHEN da.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(da.diarista_snapshot->>'nome', 'Diarista UBT')
        )
        WHEN pp.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(prp.nome_fantasia, 'Pizzaria UBT')
        )
        WHEN ap.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(pra.nome_fantasia, 'Adega UBT')
        )
        ELSE NULL
      END
    ) AS origin,
    COALESCE(
      mc.destination,
      cc.destination,
      CASE
        WHEN ped.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(ped.delivery_address, ped.delivery_referencia, 'Retirada no ponto')
        )
        WHEN da.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(da.local->>'address', da.local->>'endereco', da.local->>'bairro', 'Residência Ubatuba')
        )
        WHEN pp.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(NULLIF(BTRIM(pp.endereco_entrega), ''), 'Retirada no balcão')
        )
        WHEN ap.id IS NOT NULL THEN jsonb_build_object(
          'address', COALESCE(NULLIF(BTRIM(ap.endereco_entrega), ''), 'Retirada no balcão')
        )
        ELSE NULL
      END
    ) AS destination,
    COALESCE(mc.distance_km, cc.distance_km) AS distance_km,
    COALESCE(mc.duration_min, cc.duration_min) AS duration_min,
    COALESCE(
      mc.type,
      cc.type,
      ped.modalidade,
      CASE WHEN da.id IS NOT NULL THEN 'diaria' ELSE NULL END,
      pp.modalidade,
      ap.modalidade
    ) AS ride_type,
    COALESCE(mc.status, cc.status, ped.status, da.status, pp.status, ap.status) AS ride_status,
    COALESCE(
      NULLIF(BTRIM(ps.payment_method), ''),
      NULLIF(BTRIM(mc.payment_method), ''),
      NULLIF(BTRIM(cc.payment_method), ''),
      NULLIF(BTRIM(ped.payment_method), ''),
      NULLIF(BTRIM(da.payment_method), ''),
      NULLIF(BTRIM(pp.payment_method), ''),
      NULLIF(BTRIM(ap.payment_method), '')
    ) AS payment_method
  FROM public.pagamentos_split ps
  LEFT JOIN public.mototaxi_corridas mc
    ON ps.service_type = 'mototaxi' AND mc.id = ps.service_id
  LEFT JOIN public.carro_corridas cc
    ON ps.service_type = 'carro' AND cc.id = ps.service_id
  LEFT JOIN public.pedidos ped
    ON ps.service_type = 'ambulante' AND ped.id = ps.service_id
  LEFT JOIN public.diarista_agendamentos da
    ON ps.service_type = 'diarista' AND da.id = ps.service_id
  LEFT JOIN public.pizza_pedidos pp
    ON ps.service_type IN ('pizza', 'pizzas') AND pp.id = ps.service_id
  LEFT JOIN public.prestador_pizza prp
    ON pp.prestador_id IS NOT NULL AND prp.user_id = pp.prestador_id
  LEFT JOIN public.adega_pedidos ap
    ON ps.service_type IN ('adega', 'adegas') AND ap.id = ps.service_id
  LEFT JOIN public.prestador_adega pra
    ON ap.prestador_id IS NOT NULL AND pra.user_id = ap.prestador_id
  WHERE auth.uid() IS NOT NULL
    AND (
      mc.id IS NOT NULL
      OR cc.id IS NOT NULL
      OR ped.id IS NOT NULL
      OR da.id IS NOT NULL
      OR pp.id IS NOT NULL
      OR ap.id IS NOT NULL
      OR ps.service_type IN ('pizza', 'pizzas', 'adega', 'adegas', 'coco', 'coleta_seletiva')
    )
    AND (
      public.is_current_usuario(
        COALESCE(mc.tomador_id, cc.tomador_id, ped.tomador_id, da.tomador_id, pp.tomador_id, ap.tomador_id, ps.tomador_id)
      )
      OR public.is_current_usuario(
        COALESCE(mc.prestador_id, cc.prestador_id, ped.prestador_id, da.diarista_id, pp.prestador_id, ap.prestador_id, ps.provider_id)
      )
    )
    AND ps.status IN ('approved', 'paid', 'confirmed', 'captured', 'pending')
    AND (ps.status <> 'pending' OR ps.gateway_payment_id IS NOT NULL)
    AND (
      ps.status <> 'pending'
      OR NOT EXISTS (
        SELECT 1
        FROM public.pagamentos_split settled
        WHERE settled.service_type = ps.service_type
          AND settled.service_id = ps.service_id
          AND settled.status IN ('approved', 'paid', 'confirmed', 'captured')
      )
    )
  ORDER BY ps.created_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_financial_transactions()
 RETURNS TABLE(
   id uuid,
   transaction_id text,
   gateway_payment_id text,
   service_id uuid,
   service_type text,
   payment_method text,
   status text,
   total_amount numeric,
   base_amount numeric,
   provider_amount numeric,
   ubt_amount numeric,
   entity_amount numeric,
   prize_worker_amount numeric,
   prize_consumer_amount numeric,
   godparent_amount numeric,
   godparent_tomador_amount numeric,
   godparent_prestador_amount numeric,
   payment_route text,
   created_at timestamp with time zone,
   updated_at timestamp with time zone
 )
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_admin() THEN
    SELECT lower(coalesce(u.role, '')) INTO v_caller_role
    FROM public.usuarios u
    WHERE u.id = auth.uid()
    LIMIT 1;

    IF v_caller_role NOT IN ('super_admin', 'superadmin', 'admin', 'financeiro') THEN
      SELECT lower(coalesce(raw_app_meta_data->>'role', raw_user_meta_data->>'role', ''))
        INTO v_caller_role
      FROM auth.users
      WHERE auth.users.id = auth.uid();
    END IF;

    IF v_caller_role NOT IN ('super_admin', 'superadmin', 'admin', 'financeiro') THEN
      RAISE EXCEPTION 'Permissão insuficiente para consultar transações financeiras.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    ps.id,
    ps.transaction_id,
    ps.gateway_payment_id,
    ps.service_id,
    COALESCE(NULLIF(BTRIM(ps.service_type), ''), 'mototaxi') AS service_type,
    COALESCE(
      NULLIF(BTRIM(ps.payment_method), ''),
      NULLIF(BTRIM(mc.payment_method), ''),
      NULLIF(BTRIM(cc.payment_method), ''),
      NULLIF(BTRIM(ped.payment_method), ''),
      NULLIF(BTRIM(da.payment_method), ''),
      NULLIF(BTRIM(pp.payment_method), ''),
      NULLIF(BTRIM(ap.payment_method), ''),
      'unknown'
    ) AS payment_method,
    ps.status,
    COALESCE(ps.charged_amount, ps.total_amount, 0)::numeric AS total_amount,
    COALESCE(ps.base_amount, ps.total_amount, 0)::numeric AS base_amount,
    COALESCE(ps.provider_amount, 0)::numeric AS provider_amount,
    COALESCE(ps.ubt_amount, 0)::numeric AS ubt_amount,
    COALESCE(ps.entity_amount, 0)::numeric AS entity_amount,
    COALESCE(ps.prize_worker_amount, 0)::numeric AS prize_worker_amount,
    COALESCE(ps.prize_consumer_amount, 0)::numeric AS prize_consumer_amount,
    COALESCE(ps.godparent_amount, 0)::numeric AS godparent_amount,
    COALESCE(ps.godparent_tomador_amount, 0)::numeric AS godparent_tomador_amount,
    COALESCE(ps.godparent_prestador_amount, 0)::numeric AS godparent_prestador_amount,
    ps.payment_route,
    ps.created_at,
    ps.updated_at
  FROM public.pagamentos_split ps
  LEFT JOIN public.mototaxi_corridas mc
    ON ps.service_type = 'mototaxi' AND mc.id = ps.service_id
  LEFT JOIN public.carro_corridas cc
    ON ps.service_type = 'carro' AND cc.id = ps.service_id
  LEFT JOIN public.pedidos ped
    ON ps.service_type = 'ambulante' AND ped.id = ps.service_id
  LEFT JOIN public.diarista_agendamentos da
    ON ps.service_type = 'diarista' AND da.id = ps.service_id
  LEFT JOIN public.pizza_pedidos pp
    ON ps.service_type IN ('pizza', 'pizzas') AND pp.id = ps.service_id
  LEFT JOIN public.adega_pedidos ap
    ON ps.service_type IN ('adega', 'adegas') AND ap.id = ps.service_id
  WHERE (
    ps.status <> 'pending'
    OR NOT EXISTS (
      SELECT 1
      FROM public.pagamentos_split settled
      WHERE settled.service_type = ps.service_type
        AND settled.service_id = ps.service_id
        AND settled.status IN ('approved', 'paid', 'confirmed', 'captured')
    )
  )
  ORDER BY ps.created_at DESC;
END;
$function$;

NOTIFY pgrst, 'reload schema';
