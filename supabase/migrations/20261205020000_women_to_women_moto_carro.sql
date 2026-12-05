-- =============================================================================
-- UBT SERVIÇOS — v1.25.0: RECURSO "DE MULHER PARA MULHER" EM MOTO E CARRO
-- =============================================================================
-- 1. Padroniza public.profiles.genero ('feminino', 'masculino', 'outro', 'nao_informado')
--    com trava anti-fraude impedindo troca de gênero para 'feminino' pós-KYC aprovado
--    em prestador_mototaxi / prestador_carro (somente is_admin() pode ajustar pós-KYC).
-- 2. Adiciona atender_somente_mulheres boolean em prestador_mototaxi e prestador_carro
--    com trava rígida (only_female_providers_allowed).
-- 3. Adiciona somente_mulheres boolean e tomador_genero text em mototaxi_corridas e
--    carro_corridas com triggers rígidos de criação (only_female_passengers_allowed) e
--    aceite (only_female_driver_allowed / provider_women_only_mismatch).
-- 4. Atualiza RLS SELECT/UPDATE de mototaxi_corridas e carro_corridas via
--    public.can_provider_view_ride(...) garantindo isolamento total na fila de despacho.
-- 100% idempotente, não-destrutiva e segura para Homologação e Produção.
-- =============================================================================

-- 1) Padronização da coluna genero em public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS genero text;

-- Normaliza quaisquer valores legados antes de aplicar a constraint CHECK
UPDATE public.profiles
SET genero = CASE
  WHEN lower(trim(genero)) IN ('f', 'fem', 'feminino', 'mulher', 'female') THEN 'feminino'
  WHEN lower(trim(genero)) IN ('m', 'masc', 'masculino', 'homem', 'male') THEN 'masculino'
  WHEN lower(trim(genero)) IN ('outro', 'other', 'nao_binario', 'não binário') THEN 'outro'
  WHEN lower(trim(genero)) IN ('nao_informado', 'não informado', 'prefiro_nao_informar', '') THEN 'nao_informado'
  ELSE 'nao_informado'
END
WHERE genero IS NOT NULL
  AND genero NOT IN ('feminino', 'masculino', 'outro', 'nao_informado');

-- Backfill seguro de profiles.genero a partir de prestador_mototaxi / prestador_carro (quando profiles.genero IS NULL)
UPDATE public.profiles p
SET genero = CASE
  WHEN lower(trim(pm.gender)) IN ('f', 'fem', 'feminino', 'mulher', 'female') THEN 'feminino'
  WHEN lower(trim(pm.gender)) IN ('m', 'masc', 'masculino', 'homem', 'male') THEN 'masculino'
  WHEN lower(trim(pm.gender)) IN ('outro', 'other') THEN 'outro'
  ELSE NULL
END
FROM public.prestador_mototaxi pm
WHERE pm.user_id = p.id
  AND p.genero IS NULL
  AND pm.gender IS NOT NULL
  AND trim(pm.gender) <> '';

UPDATE public.profiles p
SET genero = CASE
  WHEN lower(trim(pc.gender)) IN ('f', 'fem', 'feminino', 'mulher', 'female') THEN 'feminino'
  WHEN lower(trim(pc.gender)) IN ('m', 'masc', 'masculino', 'homem', 'male') THEN 'masculino'
  WHEN lower(trim(pc.gender)) IN ('outro', 'other') THEN 'outro'
  ELSE NULL
END
FROM public.prestador_carro pc
WHERE pc.user_id = p.id
  AND p.genero IS NULL
  AND pc.gender IS NOT NULL
  AND trim(pc.gender) <> '';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_genero_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_genero_check
  CHECK (genero IS NULL OR genero IN ('feminino', 'masculino', 'outro', 'nao_informado'));

-- 2) Helper canônico para resolver o gênero de um usuário (SSOT: public.profiles.genero)
CREATE OR REPLACE FUNCTION public.normalize_genero_value(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_raw IS NULL OR trim(p_raw) = '' THEN NULL
    WHEN lower(trim(p_raw)) IN ('f', 'fem', 'feminino', 'mulher', 'female') THEN 'feminino'
    WHEN lower(trim(p_raw)) IN ('m', 'masc', 'masculino', 'homem', 'male') THEN 'masculino'
    WHEN lower(trim(p_raw)) IN ('outro', 'other', 'nao_binario', 'não binário') THEN 'outro'
    WHEN lower(trim(p_raw)) IN ('nao_informado', 'não informado', 'prefiro_nao_informar') THEN 'nao_informado'
    ELSE 'nao_informado'
  END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_genero(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_genero text;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'nao_informado';
  END IF;

  -- Prioridade 1: public.profiles.genero
  SELECT public.normalize_genero_value(p.genero) INTO v_genero
  FROM public.profiles p
  WHERE p.id = p_user_id
  LIMIT 1;

  IF v_genero IS NOT NULL THEN
    RETURN v_genero;
  END IF;

  -- Prioridade 2: fallback de KYC em prestador_mototaxi / prestador_carro
  SELECT public.normalize_genero_value(pm.gender) INTO v_genero
  FROM public.prestador_mototaxi pm
  WHERE pm.user_id = p_user_id
    AND pm.gender IS NOT NULL
  LIMIT 1;

  IF v_genero IS NOT NULL THEN
    RETURN v_genero;
  END IF;

  SELECT public.normalize_genero_value(pc.gender) INTO v_genero
  FROM public.prestador_carro pc
  WHERE pc.user_id = p_user_id
    AND pc.gender IS NOT NULL
  LIMIT 1;

  RETURN COALESCE(v_genero, 'nao_informado');
END;
$$;

-- 3) Trava anti-fraude em public.profiles: impede troca de gênero para 'feminino'
--    por prestador já aprovado no KYC de Mototaxi ou Carro (apenas is_admin() pode alterar)
CREATE OR REPLACE FUNCTION public.trg_fn_profiles_guard_post_kyc_genero()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_approved_kyc boolean := false;
BEGIN
  IF NEW.genero IS NOT NULL THEN
    NEW.genero := public.normalize_genero_value(NEW.genero);
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.genero IS DISTINCT FROM OLD.genero THEN
    SELECT (
      EXISTS (
        SELECT 1 FROM public.prestador_mototaxi pm
        WHERE pm.user_id = NEW.id AND pm.kyc_status = 'approved'
      )
      OR EXISTS (
        SELECT 1 FROM public.prestador_carro pc
        WHERE pc.user_id = NEW.id AND pc.kyc_status = 'approved'
      )
    ) INTO v_has_approved_kyc;

    -- Bloqueia alteração própria pós-KYC aprovado (em especial escalação para 'feminino')
    IF v_has_approved_kyc
       AND auth.uid() IS NOT NULL
       AND NOT public.is_admin()
       AND (NEW.genero = 'feminino' OR OLD.genero IS NOT NULL)
    THEN
      RAISE EXCEPTION 'post_kyc_gender_change_forbidden: Gênero validado no KYC só pode ser alterado por um administrador.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_post_kyc_genero ON public.profiles;
CREATE TRIGGER trg_profiles_guard_post_kyc_genero
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_profiles_guard_post_kyc_genero();

-- 4) Preferência da prestadora em prestador_mototaxi e prestador_carro
ALTER TABLE public.prestador_mototaxi
  ADD COLUMN IF NOT EXISTS atender_somente_mulheres boolean NOT NULL DEFAULT false;

ALTER TABLE public.prestador_carro
  ADD COLUMN IF NOT EXISTS atender_somente_mulheres boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.trg_fn_enforce_women_only_provider()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_genero text;
BEGIN
  -- Impede troca fraudulenta da coluna gender pós-KYC aprovado por usuário não-admin
  IF TG_OP = 'UPDATE'
     AND OLD.kyc_status = 'approved'
     AND NEW.gender IS DISTINCT FROM OLD.gender
     AND auth.uid() IS NOT NULL
     AND NOT public.is_admin()
  THEN
    RAISE EXCEPTION 'post_kyc_gender_change_forbidden: Gênero validado no KYC só pode ser alterado por um administrador.'
      USING ERRCODE = '42501';
  END IF;

  -- Trava rígida: atender_somente_mulheres = true é exclusivo para prestadoras com profiles.genero = 'feminino'
  IF COALESCE(NEW.atender_somente_mulheres, false) = true THEN
    v_genero := public.get_user_genero(NEW.user_id);
    IF COALESCE(v_genero, '') <> 'feminino' THEN
      RAISE EXCEPTION 'only_female_providers_allowed: O modo De Mulher para Mulher é exclusivo para prestadoras mulheres.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prestador_mototaxi_women_only ON public.prestador_mototaxi;
CREATE TRIGGER trg_prestador_mototaxi_women_only
  BEFORE INSERT OR UPDATE ON public.prestador_mototaxi
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_women_only_provider();

DROP TRIGGER IF EXISTS trg_prestador_carro_women_only ON public.prestador_carro;
CREATE TRIGGER trg_prestador_carro_women_only
  BEFORE INSERT OR UPDATE ON public.prestador_carro
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_women_only_provider();

-- 5) Colunas nas tabelas reais de corridas (mototaxi_corridas e carro_corridas)
ALTER TABLE public.mototaxi_corridas
  ADD COLUMN IF NOT EXISTS somente_mulheres boolean NOT NULL DEFAULT false;

ALTER TABLE public.mototaxi_corridas
  ADD COLUMN IF NOT EXISTS tomador_genero text;

ALTER TABLE public.carro_corridas
  ADD COLUMN IF NOT EXISTS somente_mulheres boolean NOT NULL DEFAULT false;

ALTER TABLE public.carro_corridas
  ADD COLUMN IF NOT EXISTS tomador_genero text;

CREATE INDEX IF NOT EXISTS idx_mototaxi_corridas_women_dispatch
  ON public.mototaxi_corridas (status, somente_mulheres, tomador_genero)
  WHERE prestador_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_carro_corridas_women_dispatch
  ON public.carro_corridas (status, somente_mulheres, tomador_genero)
  WHERE prestador_id IS NULL;

-- Backfill seguro de tomador_genero nas corridas existentes
UPDATE public.mototaxi_corridas mc
SET tomador_genero = public.get_user_genero(mc.tomador_id)
WHERE mc.tomador_genero IS NULL
  AND mc.tomador_id IS NOT NULL;

UPDATE public.carro_corridas cc
SET tomador_genero = public.get_user_genero(cc.tomador_id)
WHERE cc.tomador_genero IS NULL
  AND cc.tomador_id IS NOT NULL;

-- 6) Trigger rígido de criação e aceite em mototaxi_corridas e carro_corridas
CREATE OR REPLACE FUNCTION public.trg_fn_enforce_women_only_ride()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vertical text := COALESCE(TG_ARGV[0], 'mototaxi');
  v_tomador_genero text;
  v_driver_genero text;
  v_driver_women_only boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_tomador_genero := public.get_user_genero(NEW.tomador_id);
    -- Servidor é fonte única de verdade para o gênero da passageira/tomador
    NEW.tomador_genero := COALESCE(v_tomador_genero, 'nao_informado');

    IF COALESCE(NEW.somente_mulheres, false) = true THEN
      IF COALESCE(v_tomador_genero, '') <> 'feminino' THEN
        RAISE EXCEPTION 'only_female_passengers_allowed: Corridas De Mulher para Mulher só podem ser solicitadas por passageiras mulheres.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Preserva integridade de somente_mulheres e tomador_genero após criação
    NEW.somente_mulheres := COALESCE(OLD.somente_mulheres, false);
    NEW.tomador_genero := COALESCE(OLD.tomador_genero, public.get_user_genero(OLD.tomador_id), 'nao_informado');

    -- Valida atribuição / aceite de corrida por prestador
    IF NEW.prestador_id IS NOT NULL AND (OLD.prestador_id IS NULL OR NEW.prestador_id IS DISTINCT FROM OLD.prestador_id) THEN
      v_driver_genero := public.get_user_genero(NEW.prestador_id);

      -- Regra A: corrida somente_mulheres = true exige prestadora com genero = 'feminino'
      IF COALESCE(NEW.somente_mulheres, false) = true AND COALESCE(v_driver_genero, '') <> 'feminino' THEN
        RAISE EXCEPTION 'only_female_driver_allowed: Esta corrida é exclusiva De Mulher para Mulher.'
          USING ERRCODE = '42501';
      END IF;

      -- Regra B: prestadora com atender_somente_mulheres = true só pode aceitar corridas de tomadoras mulheres
      IF v_vertical = 'carro' THEN
        SELECT COALESCE(pc.atender_somente_mulheres, false) INTO v_driver_women_only
        FROM public.prestador_carro pc
        WHERE pc.user_id = NEW.prestador_id
        LIMIT 1;
      ELSE
        SELECT COALESCE(pm.atender_somente_mulheres, false) INTO v_driver_women_only
        FROM public.prestador_mototaxi pm
        WHERE pm.user_id = NEW.prestador_id
        LIMIT 1;
      END IF;

      IF COALESCE(v_driver_women_only, false) = true AND COALESCE(NEW.tomador_genero, '') <> 'feminino' THEN
        RAISE EXCEPTION 'provider_women_only_mismatch: Seu modo De Mulher para Mulher está ativo — somente passageiras mulheres.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mototaxi_corridas_women_only ON public.mototaxi_corridas;
CREATE TRIGGER trg_mototaxi_corridas_women_only
  BEFORE INSERT OR UPDATE ON public.mototaxi_corridas
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_women_only_ride('mototaxi');

DROP TRIGGER IF EXISTS trg_carro_corridas_women_only ON public.carro_corridas;
CREATE TRIGGER trg_carro_corridas_women_only
  BEFORE INSERT OR UPDATE ON public.carro_corridas
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_women_only_ride('carro');

-- 7) Helper de RLS para visibilidade e despacho de fila em Moto e Carro
CREATE OR REPLACE FUNCTION public.can_provider_view_ride(
  p_vertical text,
  p_tomador_id uuid,
  p_somente_mulheres boolean,
  p_tomador_genero text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewer_uid uuid;
  v_viewer_genero text;
  v_women_only_pref boolean := false;
  v_resolved_tomador_genero text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  v_viewer_uid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_viewer_genero := public.get_user_genero(v_viewer_uid);
  v_resolved_tomador_genero := COALESCE(
    public.normalize_genero_value(p_tomador_genero),
    public.get_user_genero(p_tomador_id),
    'nao_informado'
  );

  -- Corrida exclusiva para mulheres: somente prestadoras mulheres podem visualizar/aceitar
  IF COALESCE(p_somente_mulheres, false) = true AND COALESCE(v_viewer_genero, '') <> 'feminino' THEN
    RETURN false;
  END IF;

  -- Verifica preferência atender_somente_mulheres da prestadora na vertical correspondente
  IF lower(COALESCE(p_vertical, 'mototaxi')) = 'carro' THEN
    SELECT COALESCE(pc.atender_somente_mulheres, false) INTO v_women_only_pref
    FROM public.prestador_carro pc
    WHERE pc.user_id = v_viewer_uid OR pc.user_id = auth.uid()
    LIMIT 1;
  ELSE
    SELECT COALESCE(pm.atender_somente_mulheres, false) INTO v_women_only_pref
    FROM public.prestador_mototaxi pm
    WHERE pm.user_id = v_viewer_uid OR pm.user_id = auth.uid()
    LIMIT 1;
  END IF;

  -- Se prestadora ativou atender_somente_mulheres, visualiza exclusivamente corridas de tomadoras mulheres
  IF COALESCE(v_women_only_pref, false) = true THEN
    RETURN v_resolved_tomador_genero = 'feminino';
  END IF;

  -- Demais casos:
  -- - Prestadora mulher com atender_somente_mulheres = false vê todas (comuns e somente_mulheres)
  -- - Prestador homem vê apenas corridas comuns (somente_mulheres = false já verificado acima)
  RETURN true;
END;
$$;

-- Atualiza RLS SELECT / UPDATE em mototaxi_corridas
DROP POLICY IF EXISTS "mototaxi_corridas_select_policy" ON public.mototaxi_corridas;
CREATE POLICY "mototaxi_corridas_select_policy"
  ON public.mototaxi_corridas
  FOR SELECT
  USING (
    public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
    OR (
      status = ANY (ARRAY['searching'::text, 'pending'::text, 'buscando'::text, 'solicitado'::text])
      AND prestador_id IS NULL
      AND public.can_provider_view_ride('mototaxi', tomador_id, somente_mulheres, tomador_genero)
    )
  );

DROP POLICY IF EXISTS "mototaxi_corridas_update_policy" ON public.mototaxi_corridas;
CREATE POLICY "mototaxi_corridas_update_policy"
  ON public.mototaxi_corridas
  FOR UPDATE
  USING (
    (
      status = ANY (ARRAY['searching'::text, 'pending'::text, 'buscando'::text, 'solicitado'::text])
      AND prestador_id IS NULL
      AND public.can_provider_view_ride('mototaxi', tomador_id, somente_mulheres, tomador_genero)
    )
    OR public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  )
  WITH CHECK (
    (
      public.is_current_usuario(tomador_id)
      OR public.is_current_usuario(prestador_id)
      OR public.is_admin()
    )
    AND status <> 'paid'::text
  );

-- Atualiza RLS SELECT / UPDATE em carro_corridas
DROP POLICY IF EXISTS "carro_corridas_select_policy" ON public.carro_corridas;
CREATE POLICY "carro_corridas_select_policy"
  ON public.carro_corridas
  FOR SELECT
  USING (
    public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
    OR (
      status = ANY (ARRAY['searching'::text, 'pending'::text, 'buscando'::text, 'solicitado'::text])
      AND prestador_id IS NULL
      AND public.can_provider_view_ride('carro', tomador_id, somente_mulheres, tomador_genero)
    )
  );

DROP POLICY IF EXISTS "carro_corridas_update_policy" ON public.carro_corridas;
CREATE POLICY "carro_corridas_update_policy"
  ON public.carro_corridas
  FOR UPDATE
  USING (
    (
      status = ANY (ARRAY['searching'::text, 'pending'::text, 'buscando'::text, 'solicitado'::text])
      AND prestador_id IS NULL
      AND public.can_provider_view_ride('carro', tomador_id, somente_mulheres, tomador_genero)
    )
    OR public.is_current_usuario(tomador_id)
    OR public.is_current_usuario(prestador_id)
    OR public.is_admin()
  )
  WITH CHECK (
    (
      public.is_current_usuario(tomador_id)
      OR public.is_current_usuario(prestador_id)
      OR public.is_admin()
    )
    AND status <> 'paid'::text
  );

NOTIFY pgrst, 'reload schema';
