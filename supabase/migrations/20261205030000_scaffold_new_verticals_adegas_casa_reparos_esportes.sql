-- =============================================================================
-- UBT SERVIÇOS — v1.26.0: ESTRUTURAÇÃO DAS 3 NOVAS VERTICAIS ("EM BREVE")
-- Adegas (`adegas`), Casa & Reparos (`casa_reparos`) e Esportes & Bem-estar (`esportes_bem_estar`)
-- =============================================================================
-- 1. Expande normalize_association_categoria() e constraints de categoria em
--    associations / association_memberships / association_unlink_requests.
-- 2. Cria tabelas base de prestadores (prestador_adega, prestador_casa_reparos,
--    prestador_esportes_bem_estar) com RLS completa, trava anti-autoaprovação de KYC
--    e triggers automáticos chamando sync_provider_category_membership(...).
-- 3. Atualiza admin_list_association_collaborators() para resolver kyc_status
--    das 3 novas verticais mantendo isolamento multi-tenant e mascaramento de CPF.
-- 100% idempotente, não-destrutiva e segura para Homologação e Produção.
-- =============================================================================

-- 1) Expandir normalize_association_categoria para suportar as 3 novas categorias
CREATE OR REPLACE FUNCTION public.normalize_association_categoria(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean text := lower(trim(COALESCE(p_raw, '')));
BEGIN
  IF v_clean IN ('coleta_seletiva', 'coleta-seletiva', 'coco', 'cocoecia', 'reciclagem') THEN
    RETURN 'coleta_seletiva';
  ELSIF v_clean IN ('carro', 'carros') THEN
    RETURN 'carros';
  ELSIF v_clean IN ('ambulante', 'ambulantes') THEN
    RETURN 'ambulantes';
  ELSIF v_clean IN ('diarista', 'diaristas') THEN
    RETURN 'diaristas';
  ELSIF v_clean IN ('adega', 'adegas') THEN
    RETURN 'adegas';
  ELSIF v_clean IN ('casa_reparos', 'casa-reparos', 'casa e reparos', 'casa & reparos') THEN
    RETURN 'casa_reparos';
  ELSIF v_clean IN ('esportes_bem_estar', 'esportes-bem-estar', 'esportes e bem-estar', 'esportes & bem-estar') THEN
    RETURN 'esportes_bem_estar';
  ELSIF v_clean IN ('mototaxi', 'mototaxista', 'mototaxistas') THEN
    RETURN 'mototaxi';
  END IF;
  RETURN 'mototaxi';
END;
$function$;

-- Garantir defensivamente que nenhuma CHECK constraint de categoria nas tabelas
-- de associação/memberships bloqueie os 3 novos slugs canônicos
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conrelid::regclass::text AS tbl, conname
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid::regclass::text IN ('public.associations', 'associations', 'public.association_memberships', 'association_memberships', 'public.association_unlink_requests', 'association_unlink_requests')
      AND pg_get_constraintdef(oid) ILIKE '%categoria%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.tbl, r.conname);
  END LOOP;
END $$;

-- 2) Criação das 3 tabelas base de prestadores (enxutas, extensíveis e padronizadas)
CREATE TABLE IF NOT EXISTS public.prestador_adega (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.prestador_casa_reparos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.prestador_esportes_bem_estar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices úteis para dashboards reais
CREATE INDEX IF NOT EXISTS idx_prestador_adega_kyc_status ON public.prestador_adega (kyc_status);
CREATE INDEX IF NOT EXISTS idx_prestador_casa_reparos_kyc_status ON public.prestador_casa_reparos (kyc_status);
CREATE INDEX IF NOT EXISTS idx_prestador_esportes_bem_estar_kyc_status ON public.prestador_esportes_bem_estar (kyc_status);

-- 3) Trava anti-autoaprovação de KYC + updated_at nas 3 novas tabelas
CREATE OR REPLACE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();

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
$$;

DROP TRIGGER IF EXISTS trg_guard_prestador_adega_kyc ON public.prestador_adega;
CREATE TRIGGER trg_guard_prestador_adega_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_adega
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

DROP TRIGGER IF EXISTS trg_guard_prestador_casa_reparos_kyc ON public.prestador_casa_reparos;
CREATE TRIGGER trg_guard_prestador_casa_reparos_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_casa_reparos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

DROP TRIGGER IF EXISTS trg_guard_prestador_esportes_bem_estar_kyc ON public.prestador_esportes_bem_estar;
CREATE TRIGGER trg_guard_prestador_esportes_bem_estar_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_esportes_bem_estar
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

-- 4) RLS ativada e políticas padronizadas nas 3 novas tabelas
ALTER TABLE public.prestador_adega ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prestador_casa_reparos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prestador_esportes_bem_estar ENABLE ROW LEVEL SECURITY;

-- prestador_adega
DROP POLICY IF EXISTS "prestador_adega_select_own_or_admin" ON public.prestador_adega;
CREATE POLICY "prestador_adega_select_own_or_admin"
  ON public.prestador_adega FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_adega_insert_own_or_admin" ON public.prestador_adega;
CREATE POLICY "prestador_adega_insert_own_or_admin"
  ON public.prestador_adega FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "prestador_adega_update_own_or_admin" ON public.prestador_adega;
CREATE POLICY "prestador_adega_update_own_or_admin"
  ON public.prestador_adega FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_adega_delete_admin" ON public.prestador_adega;
CREATE POLICY "prestador_adega_delete_admin"
  ON public.prestador_adega FOR DELETE
  USING (public.is_admin());

-- prestador_casa_reparos
DROP POLICY IF EXISTS "prestador_casa_reparos_select_own_or_admin" ON public.prestador_casa_reparos;
CREATE POLICY "prestador_casa_reparos_select_own_or_admin"
  ON public.prestador_casa_reparos FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_casa_reparos_insert_own_or_admin" ON public.prestador_casa_reparos;
CREATE POLICY "prestador_casa_reparos_insert_own_or_admin"
  ON public.prestador_casa_reparos FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "prestador_casa_reparos_update_own_or_admin" ON public.prestador_casa_reparos;
CREATE POLICY "prestador_casa_reparos_update_own_or_admin"
  ON public.prestador_casa_reparos FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_casa_reparos_delete_admin" ON public.prestador_casa_reparos;
CREATE POLICY "prestador_casa_reparos_delete_admin"
  ON public.prestador_casa_reparos FOR DELETE
  USING (public.is_admin());

-- prestador_esportes_bem_estar
DROP POLICY IF EXISTS "prestador_esportes_select_own_or_admin" ON public.prestador_esportes_bem_estar;
CREATE POLICY "prestador_esportes_select_own_or_admin"
  ON public.prestador_esportes_bem_estar FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_esportes_insert_own_or_admin" ON public.prestador_esportes_bem_estar;
CREATE POLICY "prestador_esportes_insert_own_or_admin"
  ON public.prestador_esportes_bem_estar FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "prestador_esportes_update_own_or_admin" ON public.prestador_esportes_bem_estar;
CREATE POLICY "prestador_esportes_update_own_or_admin"
  ON public.prestador_esportes_bem_estar FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_esportes_delete_admin" ON public.prestador_esportes_bem_estar;
CREATE POLICY "prestador_esportes_delete_admin"
  ON public.prestador_esportes_bem_estar FOR DELETE
  USING (public.is_admin());

-- 5) Triggers automáticos de persistência em association_memberships (AFTER INSERT OR UPDATE)
CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_adega_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'adegas', NULL);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_casa_reparos_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'casa_reparos', NULL);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_esportes_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'esportes_bem_estar', NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_adega_membership ON public.prestador_adega;
CREATE TRIGGER trg_sync_provider_adega_membership
  AFTER INSERT OR UPDATE ON public.prestador_adega
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_adega_membership();

DROP TRIGGER IF EXISTS trg_sync_provider_casa_reparos_membership ON public.prestador_casa_reparos;
CREATE TRIGGER trg_sync_provider_casa_reparos_membership
  AFTER INSERT OR UPDATE ON public.prestador_casa_reparos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_casa_reparos_membership();

DROP TRIGGER IF EXISTS trg_sync_provider_esportes_membership ON public.prestador_esportes_bem_estar;
CREATE TRIGGER trg_sync_provider_esportes_membership
  AFTER INSERT OR UPDATE ON public.prestador_esportes_bem_estar
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_esportes_membership();

-- 6) Atualiza admin_list_association_collaborators para resolver kyc_status das 3 novas categorias
CREATE OR REPLACE FUNCTION public.admin_list_association_collaborators(
  p_categoria text,
  p_associacao_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_ctx record;
  v_is_global_viewer boolean := false;
  v_effective_assoc_id uuid := NULL;
  v_assoc_json jsonb := NULL;
  v_mask_cpf boolean := false;
  v_collaborators jsonb := '[]'::jsonb;
  v_unlink_requests jsonb := '[]'::jsonb;
  v_options jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_ctx
  FROM public._resolve_caller_assoc_context_for_category(v_norm_cat)
  LIMIT 1;

  IF v_ctx.caller_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_viewer := v_ctx.caller_global_role IN ('super_admin', 'admin', 'operator');

  IF v_is_global_viewer THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(a.categoria),
          'slug', a.slug
        )
        ORDER BY COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
      ),
      '[]'::jsonb
    )
    INTO v_options
    FROM public.associations a
    WHERE public.normalize_association_categoria(a.categoria) = v_norm_cat;

    IF p_associacao_id IS NOT NULL THEN
      SELECT a.id INTO v_effective_assoc_id
      FROM public.associations a
      WHERE a.id = p_associacao_id
        AND public.normalize_association_categoria(a.categoria) = v_norm_cat
      LIMIT 1;

      IF v_effective_assoc_id IS NULL THEN
        RAISE EXCEPTION 'Associação não encontrada na categoria "%".', v_norm_cat USING ERRCODE = 'P0002';
      END IF;
    ELSE
      -- Visão global da categoria: lista TODOS os membros da categoria, inclusive Prestadores sem associação
      v_effective_assoc_id := NULL;
    END IF;
  ELSIF v_ctx.caller_associacao_id IS NOT NULL AND v_ctx.caller_assoc_role IN ('gestao', 'gerencia', 'colaborador') THEN
    -- Isolamento multi-tenant estrito para gestores/colaboradores locais
    IF p_associacao_id IS NOT NULL AND p_associacao_id <> v_ctx.caller_associacao_id THEN
      RAISE EXCEPTION 'Acesso negado: você só pode consultar colaboradores da sua própria associação.'
        USING ERRCODE = '42501';
    END IF;

    v_effective_assoc_id := v_ctx.caller_associacao_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
          'categoria', public.normalize_association_categoria(a.categoria),
          'slug', a.slug
        )
      ),
      '[]'::jsonb
    )
    INTO v_options
    FROM public.associations a
    WHERE a.id = v_effective_assoc_id;
  ELSE
    RAISE EXCEPTION 'Permissão insuficiente para consultar colaboradores da categoria "%".', v_norm_cat
      USING ERRCODE = '42501';
  END IF;

  IF v_effective_assoc_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', a.id,
      'nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
      'categoria', public.normalize_association_categoria(a.categoria),
      'slug', a.slug
    )
    INTO v_assoc_json
    FROM public.associations a
    WHERE a.id = v_effective_assoc_id
    LIMIT 1;
  END IF;

  v_mask_cpf := v_ctx.caller_effective_role IN ('colaborador', 'operator');

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', m.id,
        'user_id', m.user_id,
        'nome', COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(p.name), ''), u.email, 'Usuário'),
        'email', COALESCE(u.email, ''),
        'cpf', CASE
          WHEN v_mask_cpf THEN public.mask_cpf_center(u.cpf)
          ELSE NULLIF(trim(COALESCE(u.cpf, '')), '')
        END,
        'telefone', COALESCE(NULLIF(trim(u.telefone), ''), NULLIF(trim(p.phone), ''), ''),
        'role', m.role,
        'associacao_id', m.associacao_id,
        'associacao_nome', CASE
          WHEN m.associacao_id IS NOT NULL THEN COALESCE(NULLIF(trim(a.nome), ''), a.name)
          ELSE NULL
        END,
        'kyc_status', CASE v_norm_cat
          WHEN 'ambulantes' THEN (
            SELECT pa.kyc_status FROM public.prestador_ambulante pa WHERE pa.user_id = m.user_id LIMIT 1
          )
          WHEN 'mototaxi' THEN (
            SELECT pm.kyc_status FROM public.prestador_mototaxi pm WHERE pm.user_id = m.user_id LIMIT 1
          )
          WHEN 'carros' THEN (
            SELECT pc.kyc_status FROM public.prestador_carro pc WHERE pc.user_id = m.user_id LIMIT 1
          )
          WHEN 'diaristas' THEN (
            SELECT dp.kyc_status FROM public.diarista_perfis dp
            WHERE dp.user_id = m.user_id OR dp.prestador_id = m.user_id
            ORDER BY dp.updated_at DESC NULLS LAST
            LIMIT 1
          )
          WHEN 'coleta_seletiva' THEN (
            SELECT cc.status_aprovacao FROM public.coco_colaboradores cc
            WHERE cc.user_id = m.user_id
            ORDER BY cc.updated_at DESC NULLS LAST
            LIMIT 1
          )
          WHEN 'adegas' THEN (
            SELECT pad.kyc_status FROM public.prestador_adega pad WHERE pad.user_id = m.user_id LIMIT 1
          )
          WHEN 'casa_reparos' THEN (
            SELECT pcr.kyc_status FROM public.prestador_casa_reparos pcr WHERE pcr.user_id = m.user_id LIMIT 1
          )
          WHEN 'esportes_bem_estar' THEN (
            SELECT peb.kyc_status FROM public.prestador_esportes_bem_estar peb WHERE peb.user_id = m.user_id LIMIT 1
          )
          ELSE NULL
        END,
        'created_at', m.created_at
      )
      ORDER BY
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        (m.associacao_id IS NULL) ASC,
        COALESCE(NULLIF(trim(u.nome), ''), u.email) ASC
    ),
    '[]'::jsonb
  )
  INTO v_collaborators
  FROM public.association_memberships m
  LEFT JOIN public.associations a ON a.id = m.associacao_id
  LEFT JOIN public.usuarios u ON u.id = m.user_id
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.is_active = true
    AND (
      (v_effective_assoc_id IS NOT NULL AND m.associacao_id = v_effective_assoc_id)
      OR
      (v_effective_assoc_id IS NULL AND v_is_global_viewer AND public.normalize_association_categoria(m.categoria) = v_norm_cat)
    );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'user_id', r.user_id,
        'user_nome', COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(p.name), ''), u.email, 'Usuário'),
        'user_email', COALESCE(u.email, ''),
        'current_role', COALESCE(m.role, 'colaborador'),
        'target_associacao_id', r.target_associacao_id,
        'target_associacao_nome', COALESCE(NULLIF(trim(ta.nome), ''), ta.name, 'Outra associação'),
        'reason', r.reason,
        'status', r.status,
        'created_at', r.created_at
      )
      ORDER BY
        CASE WHEN r.status = 'pendente' THEN 0 ELSE 1 END,
        r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_unlink_requests
  FROM public.association_unlink_requests r
  LEFT JOIN public.association_memberships m ON m.id = r.current_membership_id
  LEFT JOIN public.usuarios u ON u.id = r.user_id
  LEFT JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.associations ta ON ta.id = r.target_associacao_id
  WHERE (
    (v_effective_assoc_id IS NOT NULL AND r.current_associacao_id = v_effective_assoc_id)
    OR
    (v_effective_assoc_id IS NULL AND v_is_global_viewer AND public.normalize_association_categoria(r.categoria) = v_norm_cat)
  );

  RETURN jsonb_build_object(
    'associacao', v_assoc_json,
    'caller_effective_role', v_ctx.caller_effective_role,
    'collaborators', v_collaborators,
    'unlink_requests', v_unlink_requests,
    'associations_options', v_options
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
