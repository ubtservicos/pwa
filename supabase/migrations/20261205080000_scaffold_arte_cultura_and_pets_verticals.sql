-- =============================================================================
-- UBT SERVIÇOS — v1.30.0: ESTRUTURAÇÃO DE ARTE & CULTURA (SOCIAL 0% TAXA) E PETS
-- =============================================================================
-- 1. Cria public.arte_cultura_organizacoes + public.arte_cultura_doacoes
--    (com CHECK taxa_plataforma_ubt = 0 garantindo 0% lucro/comissão UBT).
-- 2. Cria public.prestador_pet com RLS, trava anti-autoaprovação KYC e trigger.
-- 3. Expande normalize_association_categoria(), admin_list_association_collaborators(),
--    admin_list_client_kyc_categories() e admin_get_provider_category_kyc_dossier()
--    para suportar 'arte_cultura' e 'pets' com isolamento estrito por categoria.
-- 4. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Expandir normalize_association_categoria para suportar 'arte_cultura' e 'pets'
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
  ELSIF v_clean IN ('arte_cultura', 'arte-cultura', 'arte_e_cultura', 'arte e cultura', 'arte & cultura') THEN
    RETURN 'arte_cultura';
  ELSIF v_clean IN ('pizza', 'pizzas', 'pizzaria', 'pizzarias') THEN
    RETURN 'pizzas';
  ELSIF v_clean IN ('pet', 'pets') THEN
    RETURN 'pets';
  ELSIF v_clean IN ('beleza', 'salao', 'estetica') THEN
    RETURN 'beleza';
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

-- 2) Arte & Cultura — Organizações (Responsabilidade Social sem fins lucrativos)
CREATE TABLE IF NOT EXISTS public.arte_cultura_organizacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_evento_ou_entidade text NOT NULL,
  cnpj_responsavel text NOT NULL,
  razao_social text,
  descricao text,
  chave_pix_doacao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  doc_tipo text CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne')),
  doc_frente_url text,
  doc_verso_url text,
  selfie_doc_url text,
  cnpj_doc_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_org_kyc_status
  ON public.arte_cultura_organizacoes (kyc_status);

DROP TRIGGER IF EXISTS trg_guard_arte_cultura_organizacoes_kyc ON public.arte_cultura_organizacoes;
CREATE TRIGGER trg_guard_arte_cultura_organizacoes_kyc
  BEFORE INSERT OR UPDATE ON public.arte_cultura_organizacoes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

ALTER TABLE public.arte_cultura_organizacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "arte_cultura_org_select_own_or_admin" ON public.arte_cultura_organizacoes;
CREATE POLICY "arte_cultura_org_select_own_or_admin"
  ON public.arte_cultura_organizacoes FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_org_insert_own_or_admin" ON public.arte_cultura_organizacoes;
CREATE POLICY "arte_cultura_org_insert_own_or_admin"
  ON public.arte_cultura_organizacoes FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_org_update_own_or_admin" ON public.arte_cultura_organizacoes;
CREATE POLICY "arte_cultura_org_update_own_or_admin"
  ON public.arte_cultura_organizacoes FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_org_delete_admin" ON public.arte_cultura_organizacoes;
CREATE POLICY "arte_cultura_org_delete_admin"
  ON public.arte_cultura_organizacoes FOR DELETE
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.trg_fn_sync_arte_cultura_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'arte_cultura', NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_arte_cultura_membership ON public.arte_cultura_organizacoes;
CREATE TRIGGER trg_sync_arte_cultura_membership
  AFTER INSERT OR UPDATE ON public.arte_cultura_organizacoes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_arte_cultura_membership();

-- 3) Arte & Cultura — Doações Diretas ao CNPJ (0% Taxa UBT garantida no banco)
CREATE TABLE IF NOT EXISTS public.arte_cultura_doacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizacao_id uuid NOT NULL REFERENCES public.arte_cultura_organizacoes(id) ON DELETE CASCADE,
  doador_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cnpj_destino text NOT NULL,
  valor_doacao numeric(10,2) NOT NULL CHECK (valor_doacao > 0),
  taxa_plataforma_ubt numeric(10,2) NOT NULL DEFAULT 0 CHECK (taxa_plataforma_ubt = 0),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'cancelled', 'failed')),
  mp_payment_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_doacoes_org
  ON public.arte_cultura_doacoes (organizacao_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_arte_cultura_doacoes_doador
  ON public.arte_cultura_doacoes (doador_id, created_at DESC);

ALTER TABLE public.arte_cultura_doacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "arte_cultura_doacoes_select_authorized" ON public.arte_cultura_doacoes;
CREATE POLICY "arte_cultura_doacoes_select_authorized"
  ON public.arte_cultura_doacoes FOR SELECT
  TO authenticated
  USING (
    doador_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.arte_cultura_organizacoes o
      WHERE o.id = organizacao_id
        AND o.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "arte_cultura_doacoes_insert_authenticated" ON public.arte_cultura_doacoes;
CREATE POLICY "arte_cultura_doacoes_insert_authenticated"
  ON public.arte_cultura_doacoes FOR INSERT
  TO authenticated
  WITH CHECK (doador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_doacoes_update_admin" ON public.arte_cultura_doacoes;
CREATE POLICY "arte_cultura_doacoes_update_admin"
  ON public.arte_cultura_doacoes FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "arte_cultura_doacoes_delete_admin" ON public.arte_cultura_doacoes;
CREATE POLICY "arte_cultura_doacoes_delete_admin"
  ON public.arte_cultura_doacoes FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 4) Pets — Tabela base de prestadores (public.prestador_pet)
CREATE TABLE IF NOT EXISTS public.prestador_pet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  doc_tipo text CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne')),
  doc_frente_url text,
  doc_verso_url text,
  selfie_doc_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prestador_pet_kyc_status
  ON public.prestador_pet (kyc_status);

DROP TRIGGER IF EXISTS trg_guard_prestador_pet_kyc ON public.prestador_pet;
CREATE TRIGGER trg_guard_prestador_pet_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_pet
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

ALTER TABLE public.prestador_pet ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prestador_pet_select_own_or_admin" ON public.prestador_pet;
CREATE POLICY "prestador_pet_select_own_or_admin"
  ON public.prestador_pet FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_pet_insert_own_or_admin" ON public.prestador_pet;
CREATE POLICY "prestador_pet_insert_own_or_admin"
  ON public.prestador_pet FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "prestador_pet_update_own_or_admin" ON public.prestador_pet;
CREATE POLICY "prestador_pet_update_own_or_admin"
  ON public.prestador_pet FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_pet_delete_admin" ON public.prestador_pet;
CREATE POLICY "prestador_pet_delete_admin"
  ON public.prestador_pet FOR DELETE
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_pet_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'pets', NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_pet_membership ON public.prestador_pet;
CREATE TRIGGER trg_sync_provider_pet_membership
  AFTER INSERT OR UPDATE ON public.prestador_pet
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_pet_membership();

-- 5) Atualizar admin_list_association_collaborators para suportar 'arte_cultura' e 'pets'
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
      v_effective_assoc_id := NULL;
    END IF;
  ELSIF v_ctx.caller_associacao_id IS NOT NULL AND v_ctx.caller_assoc_role IN ('gestao', 'gerencia', 'colaborador') THEN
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
          WHEN 'arte_cultura' THEN (
            SELECT pac.kyc_status FROM public.arte_cultura_organizacoes pac WHERE pac.user_id = m.user_id LIMIT 1
          )
          WHEN 'pizzas' THEN (
            SELECT ppz.kyc_status FROM public.prestador_pizza ppz WHERE ppz.user_id = m.user_id LIMIT 1
          )
          WHEN 'pets' THEN (
            SELECT ppet.kyc_status FROM public.prestador_pet ppet WHERE ppet.user_id = m.user_id LIMIT 1
          )
          WHEN 'beleza' THEN (
            SELECT pbl.kyc_status FROM public.prestador_beleza pbl WHERE pbl.user_id = m.user_id LIMIT 1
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

-- 6) Atualizar admin_list_client_kyc_categories para incluir 'arte_cultura' e 'pets'
CREATE OR REPLACE FUNCTION public.admin_list_client_kyc_categories(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_admin() AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Acesso restrito a administradores globais.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'categoria', t.categoria,
        'kyc_status', t.kyc_status,
        'created_at', t.created_at,
        'updated_at', t.updated_at
      )
      ORDER BY t.categoria ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT 'adegas'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_adega
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'ambulantes'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_ambulante
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'arte_cultura'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.arte_cultura_organizacoes
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'beleza'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_beleza
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'carros'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_carro
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'casa_reparos'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_casa_reparos
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'diaristas'::text AS categoria, kyc_status, created_at, updated_at
    FROM (
      SELECT kyc_status, created_at, updated_at
      FROM public.diarista_perfis
      WHERE user_id = p_user_id OR prestador_id = p_user_id
      ORDER BY updated_at DESC NULLS LAST
      LIMIT 1
    ) d
    UNION ALL
    SELECT 'esportes_bem_estar'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_esportes_bem_estar
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'mototaxi'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_mototaxi
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'pets'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_pet
    WHERE user_id = p_user_id
    UNION ALL
    SELECT 'pizzas'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_pizza
    WHERE user_id = p_user_id
  ) t;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_client_kyc_categories(uuid) TO authenticated;

-- 7) Atualizar admin_get_provider_category_kyc_dossier para incluir 'arte_cultura' e 'pets'
CREATE OR REPLACE FUNCTION public.admin_get_provider_category_kyc_dossier(
  p_user_id uuid,
  p_categoria text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_norm_cat text := public.normalize_association_categoria(p_categoria);
  v_is_global_admin boolean := false;
  v_caller_assoc_id uuid := NULL;
  v_caller_has_cat_scope boolean := false;
  v_target_assoc_id uuid := NULL;
  v_personal jsonb := '{}'::jsonb;
  v_mp jsonb := '{}'::jsonb;
  v_cat_data jsonb := NULL;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  v_is_global_admin := public.is_admin();

  IF NOT v_is_global_admin AND v_caller_uid <> p_user_id THEN
    SELECT m.associacao_id
    INTO v_caller_assoc_id
    FROM public.association_memberships m
    WHERE m.user_id = v_caller_uid
      AND m.is_active = true
      AND m.role IN ('gestao', 'gerencia', 'colaborador')
      AND public.normalize_association_categoria(m.categoria) = v_norm_cat
    LIMIT 1;

    IF FOUND THEN
      v_caller_has_cat_scope := true;
    END IF;

    IF NOT v_caller_has_cat_scope THEN
      SELECT m.associacao_id
      INTO v_caller_assoc_id
      FROM public.association_memberships m
      JOIN public.usuarios u ON u.id = m.user_id
      JOIN auth.users au ON lower(trim(au.email)) = lower(trim(u.email))
      WHERE au.id = v_caller_uid
        AND m.is_active = true
        AND m.role IN ('gestao', 'gerencia', 'colaborador')
        AND public.normalize_association_categoria(m.categoria) = v_norm_cat
      LIMIT 1;

      IF FOUND THEN
        v_caller_has_cat_scope := true;
      END IF;
    END IF;

    IF NOT v_caller_has_cat_scope THEN
      RAISE EXCEPTION 'category_scope_forbidden: Sem permissão para consultar dossiê da categoria "%".', v_norm_cat
        USING ERRCODE = '42501';
    END IF;

    IF v_caller_assoc_id IS NOT NULL THEN
      SELECT m.associacao_id
      INTO v_target_assoc_id
      FROM public.association_memberships m
      WHERE m.user_id = p_user_id
        AND m.is_active = true
        AND public.normalize_association_categoria(m.categoria) = v_norm_cat
      LIMIT 1;

      IF v_target_assoc_id IS NOT NULL AND v_target_assoc_id <> v_caller_assoc_id THEN
        RAISE EXCEPTION 'category_scope_forbidden: Prestador pertence a outra associação.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'nome', COALESCE(NULLIF(trim(p.name), ''), NULLIF(trim(u.nome), ''), au.email, ''),
    'cpf', COALESCE(NULLIF(trim(p.cpf), ''), NULLIF(trim(u.cpf), ''), ''),
    'email', COALESCE(NULLIF(trim(u.email), ''), au.email, ''),
    'telefone', COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.telefone), ''), ''),
    'data_nascimento', p.data_nascimento,
    'genero', COALESCE(NULLIF(trim(p.genero), ''), '')
  )
  INTO v_personal
  FROM auth.users au
  LEFT JOIN public.profiles p ON p.id = au.id
  LEFT JOIN public.usuarios u ON u.id = au.id
  WHERE au.id = p_user_id
  LIMIT 1;

  IF v_personal IS NULL THEN
    SELECT jsonb_build_object(
      'nome', COALESCE(NULLIF(trim(u.nome), ''), ''),
      'cpf', COALESCE(NULLIF(trim(u.cpf), ''), ''),
      'email', COALESCE(NULLIF(trim(u.email), ''), ''),
      'telefone', COALESCE(NULLIF(trim(u.telefone), ''), ''),
      'data_nascimento', NULL,
      'genero', ''
    )
    INTO v_personal
    FROM public.usuarios u
    WHERE u.id = p_user_id
    LIMIT 1;
  END IF;

  SELECT jsonb_build_object(
    'connected', true,
    'status', ma.status,
    'ambiente', ma.ambiente,
    'connected_at', ma.connected_at,
    'mercado_pago_user_id', ma.mercado_pago_user_id
  )
  INTO v_mp
  FROM public.marketplace_accounts ma
  WHERE ma.user_id = p_user_id
    AND ma.status = 'CONNECTED'
  ORDER BY ma.connected_at DESC NULLS LAST
  LIMIT 1;

  IF v_mp IS NULL THEN
    v_mp := jsonb_build_object(
      'connected', false,
      'status', 'DISCONNECTED',
      'ambiente', NULL,
      'connected_at', NULL,
      'mercado_pago_user_id', NULL
    );
  END IF;

  IF v_norm_cat = 'mototaxi' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'cnh_frente_url', COALESCE(t.cnh_frente_url, t.cnh_photo_url),
      'cnh_verso_url', t.cnh_verso_url,
      'selfie_cnh_url', COALESCE(t.selfie_cnh_url, t.selfie_url),
      'crlv_url', t.crlv_url,
      'foto_veiculo_placa_url', COALESCE(t.foto_veiculo_placa_url, t.moto_photo_url),
      'placa', COALESCE(t.placa, t.plate),
      'marca_modelo', COALESCE(t.marca_modelo, t.brand_model),
      'cor', t.cor,
      'subtipo_veiculo', t.subtipo_veiculo,
      'ear_cnh', COALESCE(t.ear_cnh, false),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_mototaxi t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'carros' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'cnh_frente_url', COALESCE(t.cnh_frente_url, t.cnh_photo_url),
      'cnh_verso_url', t.cnh_verso_url,
      'selfie_cnh_url', COALESCE(t.selfie_cnh_url, t.selfie_url),
      'crlv_url', t.crlv_url,
      'foto_veiculo_placa_url', COALESCE(t.foto_veiculo_placa_url, t.carro_photo_url),
      'placa', COALESCE(t.placa, t.plate),
      'marca_modelo', COALESCE(t.marca_modelo, t.brand_model),
      'cor', t.cor,
      'qtd_portas', COALESCE(t.qtd_portas, t.portas),
      'subtipo_veiculo', COALESCE(t.subtipo_veiculo, t.vehicle_subtype),
      'ar_condicionado', COALESCE(t.ar_condicionado, false),
      'ear_cnh', COALESCE(t.ear_cnh, t.possui_ear, false),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_carro t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'ambulantes' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'nome_comercial', t.nome_comercial,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', COALESCE(t.doc_frente_url, t.rg_cnh_frente_url),
      'doc_verso_url', COALESCE(t.doc_verso_url, t.rg_cnh_verso_url),
      'selfie_doc_url', COALESCE(t.selfie_doc_url, t.selfie_url),
      'aceita_entrega', COALESCE(t.aceita_entrega, 'entrega' = ANY(COALESCE(t.modalidades, ARRAY[]::text[]))),
      'aceita_retirada', COALESCE(t.aceita_retirada, 'retirada' = ANY(COALESCE(t.modalidades, ARRAY[]::text[]))),
      'taxa_entrega', COALESCE(t.taxa_entrega, t.delivery_fee, 0),
      'praia_atuacao', COALESCE(t.praia_atuacao, t.praia_referencia),
      'praia_outra', t.praia_outra,
      'tipo_estrutura', t.tipo_estrutura,
      'tipo_estrutura_outro', t.tipo_estrutura_outro,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_ambulante t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'diaristas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'kyc_notes', t.kyc_notes,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', COALESCE(t.doc_frente_url, t.rg_cnh_frente_url),
      'doc_verso_url', COALESCE(t.doc_verso_url, t.rg_cnh_verso_url),
      'selfie_doc_url', COALESCE(t.selfie_doc_url, t.selfie_url),
      'comprovante_residencia_url', t.comprovante_residencia_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.diarista_perfis t
    WHERE t.user_id = p_user_id OR t.prestador_id = p_user_id
    ORDER BY t.updated_at DESC NULLS LAST
    LIMIT 1;

  ELSIF v_norm_cat = 'beleza' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_beleza t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'esportes_bem_estar' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_esportes_bem_estar t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'casa_reparos' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_casa_reparos t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'pets' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_pet t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'arte_cultura' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_evento_ou_entidade', t.nome_evento_ou_entidade,
      'cnpj_responsavel', t.cnpj_responsavel,
      'razao_social', t.razao_social,
      'chave_pix_doacao', t.chave_pix_doacao,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'cnpj_doc_url', t.cnpj_doc_url,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.arte_cultura_organizacoes t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'adegas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'cep', t.cep,
      'rua', t.rua,
      'numero', t.numero,
      'bairro', t.bairro,
      'cidade', t.cidade,
      'estado', t.estado,
      'cnpj', t.cnpj,
      'cnpj_doc_url', t.cnpj_doc_url,
      'inscricao_estadual', t.inscricao_estadual,
      'inscricao_estadual_doc_url', t.inscricao_estadual_doc_url,
      'alvara_funcionamento_url', t.alvara_funcionamento_url,
      'bairros_atendidos', COALESCE(t.bairros_atendidos, ARRAY[]::text[]),
      'possui_veiculo_entrega', COALESCE(t.possui_veiculo_entrega, false),
      'veiculos_entrega', COALESCE(t.veiculos_entrega, ARRAY[]::text[]),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_adega t
    WHERE t.user_id = p_user_id
    LIMIT 1;

  ELSIF v_norm_cat = 'pizzas' THEN
    SELECT jsonb_build_object(
      'kyc_status', t.kyc_status,
      'nome_fantasia', t.nome_fantasia,
      'doc_tipo', COALESCE(t.doc_tipo, 'rg'),
      'doc_frente_url', t.doc_frente_url,
      'doc_verso_url', t.doc_verso_url,
      'selfie_doc_url', t.selfie_doc_url,
      'cep', t.cep,
      'rua', t.rua,
      'numero', t.numero,
      'bairro', t.bairro,
      'cidade', t.cidade,
      'estado', t.estado,
      'cnpj', t.cnpj,
      'cnpj_doc_url', t.cnpj_doc_url,
      'inscricao_estadual', t.inscricao_estadual,
      'inscricao_estadual_doc_url', t.inscricao_estadual_doc_url,
      'alvara_funcionamento_url', t.alvara_funcionamento_url,
      'bairros_atendidos', COALESCE(t.bairros_atendidos, ARRAY[]::text[]),
      'possui_veiculo_entrega', COALESCE(t.possui_veiculo_entrega, false),
      'veiculos_entrega', COALESCE(t.veiculos_entrega, ARRAY[]::text[]),
      'permite_meio_a_meio', COALESCE(t.permite_meio_a_meio, true),
      'tamanhos_ativos', COALESCE(t.tamanhos_ativos, ARRAY['broto','media','grande','familia']::text[]),
      'tempo_medio_preparo_min', COALESCE(t.tempo_medio_preparo_min, 40),
      'created_at', t.created_at,
      'updated_at', t.updated_at
    )
    INTO v_cat_data
    FROM public.prestador_pizza t
    WHERE t.user_id = p_user_id
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'categoria', v_norm_cat,
    'dados_pessoais', COALESCE(v_personal, '{}'::jsonb),
    'mercado_pago', v_mp,
    'categoria_dados', v_cat_data
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_get_provider_category_kyc_dossier(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
