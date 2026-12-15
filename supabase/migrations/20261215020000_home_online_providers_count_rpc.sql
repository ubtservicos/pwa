-- ============================================================================
-- Migration: 20261215020000_home_online_providers_count_rpc.sql
-- Release:   v1.47.1-home-category-online-counters
-- Escopo:    100% DDL PURA (ZERO SEEDS / ZERO DADOS DE TESTE)
--   Cria a RPC SECURITY DEFINER `public.get_home_online_provider_counts(boolean)`
--   retornando jsonb com a contagem inteira de prestadores/estabelecimentos
--   realmente online por vertical ativa, sem expor PII e blindando `is_teste`
--   no servidor (apenas `fepasantander@gmail.com` ou admin/super_admin podem
--   honrar `p_include_test = true`).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_home_online_provider_counts(
  p_include_test boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_is_authorized boolean := false;
  v_allow_test boolean := false;

  v_pizzas integer := 0;
  v_adegas integer := 0;
  v_diaristas integer := 0;
  v_mototaxi integer := 0;
  v_carros integer := 0;
  v_ambulantes integer := 0;
  v_coco integer := 0;
  v_arte_cultura integer := 0;
BEGIN
  IF v_email = 'fepasantander@gmail.com' THEN
    v_is_authorized := true;
  ELSIF v_uid IS NOT NULL THEN
    BEGIN
      v_is_authorized := coalesce(public.is_admin(), false);
    EXCEPTION WHEN OTHERS THEN
      v_is_authorized := false;
    END;
  END IF;

  v_allow_test := coalesce(p_include_test, false) AND v_is_authorized;

  -- 1. Pizzas: prestador_pizza online + aprovado + ativo (mesmo critério de PizzasDiscoveryPage)
  SELECT count(DISTINCT pp.user_id)::integer
    INTO v_pizzas
    FROM public.prestador_pizza pp
    LEFT JOIN public.usuarios u ON u.id = pp.user_id
   WHERE pp.online = true
     AND pp.kyc_status = 'approved'
     AND coalesce(pp.ativo, true) = true
     AND (
       v_allow_test
       OR (coalesce(pp.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 2. Adegas: prestador_adega online + aprovado + ativo (mesmo critério de AdegasDiscoveryPage)
  SELECT count(DISTINCT pa.user_id)::integer
    INTO v_adegas
    FROM public.prestador_adega pa
    LEFT JOIN public.usuarios u ON u.id = pa.user_id
   WHERE pa.online = true
     AND pa.kyc_status = 'approved'
     AND coalesce(pa.ativo, true) = true
     AND (
       v_allow_test
       OR (coalesce(pa.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 3. Diaristas: diarista_perfis online + aprovado (mesmo critério de DiaristasBuscaPage)
  SELECT count(DISTINCT dp.user_id)::integer
    INTO v_diaristas
    FROM public.diarista_perfis dp
    LEFT JOIN public.usuarios u ON u.id = dp.user_id
   WHERE dp.is_online = true
     AND dp.kyc_status = 'approved'
     AND (
       v_allow_test
       OR (coalesce(dp.is_teste, false) = false AND coalesce(u.is_teste, false) = false)
     );

  -- 4. Mototaxi: mototaxi_sessoes online + prestador_mototaxi aprovado (mesmo critério de MototaxiTomador)
  SELECT count(DISTINCT ms.prestador_id)::integer
    INTO v_mototaxi
    FROM public.mototaxi_sessoes ms
    INNER JOIN public.prestador_mototaxi pm ON pm.user_id = ms.prestador_id
    LEFT JOIN public.usuarios u ON u.id = ms.prestador_id
   WHERE ms.is_online = true
     AND pm.kyc_status = 'approved'
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 5. Carros: carro_sessoes online + prestador_carro aprovado (mesmo critério de CarroTomador)
  SELECT count(DISTINCT cs.prestador_id)::integer
    INTO v_carros
    FROM public.carro_sessoes cs
    INNER JOIN public.prestador_carro pc ON pc.user_id = cs.prestador_id
    LEFT JOIN public.usuarios u ON u.id = cs.prestador_id
   WHERE cs.is_online = true
     AND pc.kyc_status = 'approved'
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 6. Ambulantes: ambulante_sessions online + prestador_ambulante aprovado (mesmo critério de AmbulantesDiscoveryPage)
  SELECT count(DISTINCT s.prestador_id)::integer
    INTO v_ambulantes
    FROM public.ambulante_sessions s
    INNER JOIN public.prestador_ambulante pa ON pa.user_id = s.prestador_id
    LEFT JOIN public.usuarios u ON u.id = s.prestador_id
   WHERE s.is_online = true
     AND pa.kyc_status = 'approved'
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 7. Côco & Cia: coco_caminhoes em turno online e aprovados (mesmo critério de CocoPage / CocoOnlinePage)
  SELECT count(*)::integer
    INTO v_coco
    FROM public.coco_caminhoes c
    LEFT JOIN public.usuarios u ON u.id = c.prestador_id
   WHERE c.is_online = true
     AND c.status_aprovacao IN ('approved', 'aprovado')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  -- 8. Arte & Cultura: organizações/artistas aprovados e ativos
  SELECT count(DISTINCT ao.id)::integer
    INTO v_arte_cultura
    FROM public.arte_cultura_organizacoes ao
    LEFT JOIN public.usuarios u ON u.id = ao.user_id
   WHERE ao.kyc_status = 'approved'
     AND coalesce(ao.ativo, true) = true
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  RETURN jsonb_build_object(
    'pizzas', coalesce(v_pizzas, 0),
    'adegas', coalesce(v_adegas, 0),
    'diaristas', coalesce(v_diaristas, 0),
    'mototaxi', coalesce(v_mototaxi, 0),
    'carros', coalesce(v_carros, 0),
    'ambulantes', coalesce(v_ambulantes, 0),
    'coco', coalesce(v_coco, 0),
    'arte_cultura', coalesce(v_arte_cultura, 0)
  );
END;
$$;

COMMENT ON FUNCTION public.get_home_online_provider_counts(boolean) IS
  'Retorna contagem inteira em jsonb de prestadores/estabelecimentos online por vertical ativa para os cards da Home, blindando registros is_teste no servidor (v1.47.1).';

REVOKE ALL ON FUNCTION public.get_home_online_provider_counts(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_home_online_provider_counts(boolean) TO authenticated, anon, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_read_only_user') THEN
    GRANT EXECUTE ON FUNCTION public.get_home_online_provider_counts(boolean) TO supabase_read_only_user;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
