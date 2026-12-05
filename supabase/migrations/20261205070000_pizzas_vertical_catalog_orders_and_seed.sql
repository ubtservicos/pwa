-- =============================================================================
-- UBT SERVIÇOS — v1.29.0: RELEASE 1 DA VERTICAL PIZZAS (DB + KYC + SEED + PEDIDOS)
-- =============================================================================
-- 1. Cria public.prestador_pizza (identidade/KYC 7 etapas, endereço/Maps,
--    entrega/retirada, frete e regras de pizza Meio a Meio & tamanhos) com RLS,
--    trava anti-autoaprovação kyc_self_approval_forbidden e trigger automático
--    sync_provider_category_membership(NEW.user_id, 'pizzas', NULL).
-- 2. Expande normalize_association_categoria(), admin_list_association_collaborators(),
--    admin_list_client_kyc_categories() e admin_get_provider_category_kyc_dossier()
--    para suportar 'pizzas' com isolamento estrito por categoria.
-- 3. Cria public.pizza_catalogo_itens (dupla autonomia: globais + próprios),
--    public.prestador_pizza_cardapio_config, RPC admin_list_pizza_catalog_with_avg(),
--    public.pizza_pedidos e public.pizza_pedido_itens (com CHECK de banco que
--    garante predominância do maior valor em Meio a Meio).
-- 4. Injeta o seed canônico completo e idempotente (57 itens nas 6 seções).
-- 5. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Expandir normalize_association_categoria para incluir 'pizzas'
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
  ELSIF v_clean IN ('pizza', 'pizzas', 'pizzaria', 'pizzarias') THEN
    RETURN 'pizzas';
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

-- 2) Tabela public.prestador_pizza (estabelecimento físico + regras de pizzaria)
CREATE TABLE IF NOT EXISTS public.prestador_pizza (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nome_fantasia text,
  descricao text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  estado text NOT NULL DEFAULT 'SP',
  cep text,
  rua text,
  numero text,
  bairro text,
  kyc_status text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending', 'approved', 'rejected')),
  ativo boolean NOT NULL DEFAULT false,
  doc_tipo text CHECK (doc_tipo IS NULL OR doc_tipo IN ('rg', 'cnh', 'passaporte', 'rne')),
  doc_frente_url text,
  doc_verso_url text,
  selfie_doc_url text,
  cnpj text,
  cnpj_doc_url text,
  inscricao_estadual text,
  inscricao_estadual_doc_url text,
  alvara_funcionamento_url text,
  bairros_atendidos text[] NOT NULL DEFAULT '{}'::text[],
  possui_veiculo_entrega boolean NOT NULL DEFAULT false,
  veiculos_entrega text[] NOT NULL DEFAULT '{}'::text[],
  latitude double precision,
  longitude double precision,
  online boolean NOT NULL DEFAULT false,
  aceita_entrega boolean NOT NULL DEFAULT true,
  aceita_retirada boolean NOT NULL DEFAULT true,
  taxa_entrega numeric(10,2) NOT NULL DEFAULT 0 CHECK (taxa_entrega >= 0),
  aviso_frete_ativo boolean NOT NULL DEFAULT true,
  horario_funcionamento text,
  tempo_medio_preparo_min int NOT NULL DEFAULT 40 CHECK (tempo_medio_preparo_min > 0),
  permite_meio_a_meio boolean NOT NULL DEFAULT true,
  tamanhos_ativos text[] NOT NULL DEFAULT ARRAY['broto', 'media', 'grande', 'familia']::text[],
  multiplicador_broto numeric(4,2) NOT NULL DEFAULT 0.65 CHECK (multiplicador_broto > 0),
  multiplicador_media numeric(4,2) NOT NULL DEFAULT 0.85 CHECK (multiplicador_media > 0),
  multiplicador_familia numeric(4,2) NOT NULL DEFAULT 1.25 CHECK (multiplicador_familia > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prestador_pizza_kyc_status
  ON public.prestador_pizza (kyc_status);

CREATE INDEX IF NOT EXISTS idx_prestador_pizza_online_approved
  ON public.prestador_pizza (online, kyc_status);

-- Trava anti-autoaprovação KYC + updated_at
DROP TRIGGER IF EXISTS trg_guard_prestador_pizza_kyc ON public.prestador_pizza;
CREATE TRIGGER trg_guard_prestador_pizza_kyc
  BEFORE INSERT OR UPDATE ON public.prestador_pizza
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_new_vertical_provider_kyc();

-- RLS (4 policies padronizadas)
ALTER TABLE public.prestador_pizza ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prestador_pizza_select_own_admin_or_public_online" ON public.prestador_pizza;
CREATE POLICY "prestador_pizza_select_own_admin_or_public_online"
  ON public.prestador_pizza FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR (kyc_status = 'approved' AND online = true)
  );

DROP POLICY IF EXISTS "prestador_pizza_insert_own_or_admin" ON public.prestador_pizza;
CREATE POLICY "prestador_pizza_insert_own_or_admin"
  ON public.prestador_pizza FOR INSERT
  WITH CHECK ((user_id = auth.uid() AND kyc_status = 'pending') OR public.is_admin());

DROP POLICY IF EXISTS "prestador_pizza_update_own_or_admin" ON public.prestador_pizza;
CREATE POLICY "prestador_pizza_update_own_or_admin"
  ON public.prestador_pizza FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "prestador_pizza_delete_admin" ON public.prestador_pizza;
CREATE POLICY "prestador_pizza_delete_admin"
  ON public.prestador_pizza FOR DELETE
  USING (public.is_admin());

-- Trigger automático AFTER INSERT OR UPDATE -> sync_provider_category_membership(..., 'pizzas', NULL)
CREATE OR REPLACE FUNCTION public.trg_fn_sync_provider_pizza_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_provider_category_membership(NEW.user_id, 'pizzas', NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_provider_pizza_membership ON public.prestador_pizza;
CREATE TRIGGER trg_sync_provider_pizza_membership
  AFTER INSERT OR UPDATE ON public.prestador_pizza
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_provider_pizza_membership();

-- 3) Atualizar admin_list_association_collaborators para incluir 'pizzas'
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
          WHEN 'pizzas' THEN (
            SELECT ppz.kyc_status FROM public.prestador_pizza ppz WHERE ppz.user_id = m.user_id LIMIT 1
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

-- 4) Atualizar admin_list_client_kyc_categories para incluir 'pizzas'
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
    SELECT 'pizzas'::text AS categoria, kyc_status, created_at, updated_at
    FROM public.prestador_pizza
    WHERE user_id = p_user_id
  ) t;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_client_kyc_categories(uuid) TO authenticated;

-- 5) Atualizar admin_get_provider_category_kyc_dossier para incluir 'pizzas'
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

-- 6) Helper RLS para gestor/gerência de Pizzas
CREATE OR REPLACE FUNCTION public.is_pizza_catalog_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.association_memberships m
      WHERE m.user_id = auth.uid()
        AND m.is_active = true
        AND m.role IN ('gestao', 'gerencia')
        AND public.normalize_association_categoria(m.categoria) = 'pizzas'
    );
$$;

-- 7) Catálogo Global + Itens Próprios do Prestador (public.pizza_catalogo_itens)
CREATE TABLE IF NOT EXISTS public.pizza_catalogo_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  secao text NOT NULL CHECK (
    secao IN ('tradicionais', 'especiais', 'vegetarianas', 'doces', 'bordas', 'bebidas')
  ),
  ingrediente_principal text NOT NULL CHECK (
    ingrediente_principal IN (
      'queijos',
      'carnes_embutidos',
      'frango',
      'frutos_do_mar',
      'vegetais',
      'doces',
      'bordas_adicionais',
      'bebidas'
    )
  ),
  nome text NOT NULL,
  descricao text,
  ingredientes_tags text[] NOT NULL DEFAULT '{}'::text[],
  preco_sugerido numeric(10,2) NOT NULL DEFAULT 0 CHECK (preco_sugerido >= 0),
  permite_meio_a_meio boolean NOT NULL DEFAULT true,
  ativo_padrao boolean NOT NULL DEFAULT true,
  ordem int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pizza_catalogo_global_item
  ON public.pizza_catalogo_itens (secao, nome)
  WHERE prestador_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_pizza_catalogo_secao_ordem
  ON public.pizza_catalogo_itens (secao, ordem, nome);

CREATE INDEX IF NOT EXISTS idx_pizza_catalogo_ingrediente
  ON public.pizza_catalogo_itens (ingrediente_principal, secao);

CREATE INDEX IF NOT EXISTS idx_pizza_catalogo_prestador
  ON public.pizza_catalogo_itens (prestador_id)
  WHERE prestador_id IS NOT NULL;

ALTER TABLE public.pizza_catalogo_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pizza_catalogo_select_all" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_select_all"
  ON public.pizza_catalogo_itens
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "pizza_catalogo_insert_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_insert_authorized"
  ON public.pizza_catalogo_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR (prestador_id = auth.uid())
  );

DROP POLICY IF EXISTS "pizza_catalogo_update_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_update_authorized"
  ON public.pizza_catalogo_itens
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR (prestador_id = auth.uid())
  )
  WITH CHECK (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR (prestador_id = auth.uid())
  );

DROP POLICY IF EXISTS "pizza_catalogo_delete_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_delete_authorized"
  ON public.pizza_catalogo_itens
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR (prestador_id = auth.uid())
  );

-- 8) Personalização Individual por Prestador (public.prestador_pizza_cardapio_config)
CREATE TABLE IF NOT EXISTS public.prestador_pizza_cardapio_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.pizza_catalogo_itens(id) ON DELETE CASCADE,
  nome_custom text,
  descricao_custom text,
  preco_venda numeric(10,2) NOT NULL CHECK (preco_venda >= 0),
  ativo boolean NOT NULL DEFAULT true,
  em_estoque boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prestador_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_pizza_cardapio_cfg_item_ativo
  ON public.prestador_pizza_cardapio_config (item_id, ativo);

ALTER TABLE public.prestador_pizza_cardapio_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pizza_cardapio_cfg_select_all" ON public.prestador_pizza_cardapio_config;
CREATE POLICY "pizza_cardapio_cfg_select_all"
  ON public.prestador_pizza_cardapio_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "pizza_cardapio_cfg_insert_own" ON public.prestador_pizza_cardapio_config;
CREATE POLICY "pizza_cardapio_cfg_insert_own"
  ON public.prestador_pizza_cardapio_config
  FOR INSERT
  TO authenticated
  WITH CHECK (prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "pizza_cardapio_cfg_update_own" ON public.prestador_pizza_cardapio_config;
CREATE POLICY "pizza_cardapio_cfg_update_own"
  ON public.prestador_pizza_cardapio_config
  FOR UPDATE
  TO authenticated
  USING (prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "pizza_cardapio_cfg_delete_own" ON public.prestador_pizza_cardapio_config;
CREATE POLICY "pizza_cardapio_cfg_delete_own"
  ON public.prestador_pizza_cardapio_config
  FOR DELETE
  TO authenticated
  USING (prestador_id = auth.uid() OR public.is_admin());

-- 9) RPC admin_list_pizza_catalog_with_avg()
CREATE OR REPLACE FUNCTION public.admin_list_pizza_catalog_with_avg()
RETURNS TABLE (
  id uuid,
  secao text,
  ingrediente_principal text,
  nome text,
  descricao text,
  ingredientes_tags text[],
  preco_sugerido numeric(10,2),
  permite_meio_a_meio boolean,
  ativo_padrao boolean,
  ordem int,
  media_preco_prestadores numeric(10,2),
  total_prestadores_ativos int,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.id,
    i.secao,
    i.ingrediente_principal,
    i.nome,
    i.descricao,
    i.ingredientes_tags,
    i.preco_sugerido,
    i.permite_meio_a_meio,
    i.ativo_padrao,
    i.ordem,
    ROUND(AVG(c.preco_venda), 2)::numeric(10,2) AS media_preco_prestadores,
    COUNT(c.id)::int AS total_prestadores_ativos,
    i.created_at,
    i.updated_at
  FROM public.pizza_catalogo_itens i
  LEFT JOIN public.prestador_pizza_cardapio_config c
    ON c.item_id = i.id
   AND c.ativo = true
   AND c.preco_venda > 0
  WHERE i.prestador_id IS NULL
  GROUP BY i.id
  ORDER BY i.secao ASC, i.ordem ASC, i.nome ASC;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_pizza_catalog_with_avg() TO authenticated;

-- 10) Tabelas de Pedidos de Pizzas (public.pizza_pedidos e public.pizza_pedido_itens)
CREATE TABLE IF NOT EXISTS public.pizza_pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tomador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  prestador_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  modalidade text NOT NULL CHECK (modalidade IN ('entrega', 'retirada')),
  endereco_entrega text,
  delivery_lat double precision,
  delivery_lng double precision,
  observacoes text,
  subtotal numeric(10,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  taxa_entrega numeric(10,2) NOT NULL DEFAULT 0 CHECK (taxa_entrega >= 0),
  total numeric(10,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN (
      'pending',
      'confirmed',
      'preparing',
      'out_for_delivery',
      'ready_for_pickup',
      'completed',
      'cancelled'
    )
  ),
  payment_status text NOT NULL DEFAULT 'pending',
  payment_method text,
  pix_copy_paste text,
  mp_payment_id text,
  mototaxi_corrida_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pizza_pedidos_prestador_status
  ON public.pizza_pedidos (prestador_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pizza_pedidos_tomador_created
  ON public.pizza_pedidos (tomador_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.pizza_pedido_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.pizza_pedidos(id) ON DELETE CASCADE,
  tipo_item text NOT NULL CHECK (tipo_item IN ('pizza', 'bebida')),
  tamanho text CHECK (tamanho IS NULL OR tamanho IN ('broto', 'media', 'grande', 'familia')),
  is_meio_a_meio boolean NOT NULL DEFAULT false,
  sabor_1_id uuid REFERENCES public.pizza_catalogo_itens(id) ON DELETE SET NULL,
  sabor_1_nome text NOT NULL,
  sabor_1_preco numeric(10,2) NOT NULL CHECK (sabor_1_preco >= 0),
  sabor_2_id uuid REFERENCES public.pizza_catalogo_itens(id) ON DELETE SET NULL,
  sabor_2_nome text,
  sabor_2_preco numeric(10,2) CHECK (sabor_2_preco IS NULL OR sabor_2_preco >= 0),
  borda_id uuid REFERENCES public.pizza_catalogo_itens(id) ON DELETE SET NULL,
  borda_nome text,
  borda_preco numeric(10,2) NOT NULL DEFAULT 0 CHECK (borda_preco >= 0),
  quantidade int NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  preco_unitario numeric(10,2) NOT NULL CHECK (preco_unitario >= 0),
  subtotal numeric(10,2) NOT NULL CHECK (subtotal >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pizza_meio_a_meio_maior_valor CHECK (
    (NOT is_meio_a_meio)
    OR (
      sabor_2_nome IS NOT NULL
      AND sabor_2_preco IS NOT NULL
      AND preco_unitario >= GREATEST(sabor_1_preco, COALESCE(sabor_2_preco, 0)) + borda_preco
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_pizza_pedido_itens_pedido
  ON public.pizza_pedido_itens (pedido_id);

ALTER TABLE public.pizza_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pizza_pedido_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pizza_pedidos_select_participants" ON public.pizza_pedidos;
CREATE POLICY "pizza_pedidos_select_participants"
  ON public.pizza_pedidos
  FOR SELECT
  TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "pizza_pedidos_insert_tomador" ON public.pizza_pedidos;
CREATE POLICY "pizza_pedidos_insert_tomador"
  ON public.pizza_pedidos
  FOR INSERT
  TO authenticated
  WITH CHECK (tomador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "pizza_pedidos_update_participants" ON public.pizza_pedidos;
CREATE POLICY "pizza_pedidos_update_participants"
  ON public.pizza_pedidos
  FOR UPDATE
  TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "pizza_pedido_itens_select_participants" ON public.pizza_pedido_itens;
CREATE POLICY "pizza_pedido_itens_select_participants"
  ON public.pizza_pedido_itens
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.pizza_pedidos p
      WHERE p.id = pedido_id
        AND (p.tomador_id = auth.uid() OR p.prestador_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "pizza_pedido_itens_insert_tomador" ON public.pizza_pedido_itens;
CREATE POLICY "pizza_pedido_itens_insert_tomador"
  ON public.pizza_pedido_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.pizza_pedidos p
      WHERE p.id = pedido_id
        AND (p.tomador_id = auth.uid() OR public.is_admin())
    )
  );

-- 11) Seed Canônico Completo e Idempotente (57 itens nas 6 seções)
INSERT INTO public.pizza_catalogo_itens (
  prestador_id, secao, ingrediente_principal, nome, descricao, ingredientes_tags, preco_sugerido, permite_meio_a_meio, ativo_padrao, ordem
)
VALUES
  -- 1. TRADICIONAIS (15 itens)
  -- Queijos (6)
  (NULL, 'tradicionais', 'queijos', 'Muçarela', 'Molho de tomate artesanal, muçarela especial, tomate fatiado e orégano', ARRAY['mussarela','queijo','tomate','oregano'], 54.00, true, true, 10),
  (NULL, 'tradicionais', 'queijos', 'Marguerita', 'Molho de tomate, muçarela, rodelas de tomate, parmesão e manjericão fresco', ARRAY['mussarela','tomate','manjericao','parmesao'], 58.00, true, true, 20),
  (NULL, 'tradicionais', 'queijos', 'Quatro Queijos', 'Muçarela, provolone, parmesão e catupiry original', ARRAY['mussarela','provolone','parmesao','catupiry','queijo'], 64.00, true, true, 30),
  (NULL, 'tradicionais', 'queijos', 'Napolitana', 'Molho de tomate, muçarela, rodelas de tomate, parmesão ralado e alho frito', ARRAY['mussarela','tomate','parmesao','alho'], 56.00, true, true, 40),
  (NULL, 'tradicionais', 'queijos', 'Alho e Óleo', 'Molho de tomate, muçarela, alho dourado no azeite e orégano', ARRAY['mussarela','alho','azeite','oregano'], 56.00, true, true, 50),
  (NULL, 'tradicionais', 'queijos', 'Provolone', 'Molho de tomate, queijo provolone defumado, muçarela e azeitonas', ARRAY['provolone','mussarela','queijo','azeitona'], 60.00, true, true, 60),
  -- Carnes & Embutidos (6)
  (NULL, 'tradicionais', 'carnes_embutidos', 'Calabresa', 'Molho de tomate, linguiça calabresa fatiada, cebola roxa e orégano', ARRAY['calabresa','cebola','oregano'], 56.00, true, true, 70),
  (NULL, 'tradicionais', 'carnes_embutidos', 'Portuguesa', 'Presunto, muçarela, ovos cozidos, cebola, ervilha, palmito e azeitonas', ARRAY['presunto','mussarela','ovo','cebola','ervilha','palmito'], 62.00, true, true, 80),
  (NULL, 'tradicionais', 'carnes_embutidos', 'Toscana', 'Linguiça calabresa moída temperada, muçarela, cebola e cheiro-verde', ARRAY['calabresa','mussarela','cebola'], 60.00, true, true, 90),
  (NULL, 'tradicionais', 'carnes_embutidos', 'Bacon com Milho', 'Muçarela, cubos de bacon crocante, milho verde e orégano', ARRAY['bacon','milho','mussarela'], 62.00, true, true, 100),
  (NULL, 'tradicionais', 'carnes_embutidos', 'Baiana', 'Calabresa moída, ovos, cebola, pimenta calabresa e molho de tomate', ARRAY['calabresa','ovo','cebola','pimenta'], 60.00, true, true, 110),
  (NULL, 'tradicionais', 'carnes_embutidos', 'Presunto com Queijo', 'Molho de tomate, presunto cozido fatiado, muçarela e orégano', ARRAY['presunto','mussarela','queijo'], 56.00, true, true, 120),
  -- Frango (2)
  (NULL, 'tradicionais', 'frango', 'Frango com Catupiry', 'Peito de frango desfiado temperado coberto com catupiry original', ARRAY['frango','catupiry'], 62.00, true, true, 130),
  (NULL, 'tradicionais', 'frango', 'Caipira', 'Frango desfiado, milho verde selecionado e catupiry original', ARRAY['frango','milho','catupiry'], 64.00, true, true, 140),
  -- Frutos do Mar (1)
  (NULL, 'tradicionais', 'frutos_do_mar', 'Atum com Cebola', 'Atum sólido selecionado, cebola fatiada, azeitonas e orégano', ARRAY['atum','cebola','azeitona'], 64.00, true, true, 150),

  -- 2. ESPECIAIS (13 itens)
  -- Carnes & Embutidos (6)
  (NULL, 'especiais', 'carnes_embutidos', 'Pepperoni', 'Molho de tomate, muçarela especial e fatias generosas de pepperoni', ARRAY['pepperoni','mussarela'], 68.00, true, true, 10),
  (NULL, 'especiais', 'carnes_embutidos', 'Lombo Canadense com Catupiry', 'Lombo canadense defumado, cebola, muçarela e catupiry original', ARRAY['lombo','catupiry','mussarela','cebola'], 68.00, true, true, 20),
  (NULL, 'especiais', 'carnes_embutidos', 'Carne Seca com Catupiry', 'Carne seca desfiada acebolada, muçarela e catupiry cremoso', ARRAY['carne seca','catupiry','cebola','mussarela'], 74.00, true, true, 30),
  (NULL, 'especiais', 'carnes_embutidos', 'Filé Mignon com Cheddar/Catupiry', 'Tiras de filé mignon grelhado, muçarela e cobertura de cheddar ou catupiry', ARRAY['file mignon','cheddar','catupiry','mussarela'], 78.00, true, true, 40),
  (NULL, 'especiais', 'carnes_embutidos', 'Calabresa Especial com Catupiry', 'Calabresa artesanal fatiada, muçarela, cebola e catupiry original', ARRAY['calabresa','catupiry','mussarela','cebola'], 66.00, true, true, 50),
  (NULL, 'especiais', 'carnes_embutidos', 'Parma com Rúcula', 'Muçarela de búfala, presunto parma fatiado, rúcula fresca e lascas de parmesão', ARRAY['parma','rucula','mussarela','parmesao'], 78.00, true, true, 60),
  -- Frutos do Mar (3)
  (NULL, 'especiais', 'frutos_do_mar', 'Camarão com Catupiry', 'Camarões refogados no alho e ervas, muçarela e catupiry original', ARRAY['camarao','catupiry','mussarela','alho'], 84.00, true, true, 70),
  (NULL, 'especiais', 'frutos_do_mar', 'Bacalhau à Portuguesa', 'Bacalhau desfiado no azeite, ovos, cebola, pimentão e azeitonas pretas', ARRAY['bacalhau','azeite','ovo','cebola','azeitona'], 82.00, true, true, 80),
  (NULL, 'especiais', 'frutos_do_mar', 'Atum Especial com Muçarela', 'Atum sólido especial coberto com muçarela gratinada e tomate', ARRAY['atum','mussarela','tomate'], 70.00, true, true, 90),
  -- Frango (2)
  (NULL, 'especiais', 'frango', 'Frango ao Barbecue com Bacon', 'Frango desfiado, bacon crocante, muçarela e molho barbecue defumado', ARRAY['frango','barbecue','bacon','mussarela'], 68.00, true, true, 100),
  (NULL, 'especiais', 'frango', 'Peito de Peru com Cream Cheese', 'Peito de peru defumado, cream cheese cremoso, muçarela e orégano', ARRAY['peito de peru','cream cheese','mussarela'], 72.00, true, true, 110),
  -- Queijos (2)
  (NULL, 'especiais', 'queijos', 'Cinco Queijos', 'Muçarela, provolone, parmesão, gorgonzola e catupiry original', ARRAY['mussarela','provolone','parmesao','gorgonzola','catupiry','queijo'], 70.00, true, true, 120),
  (NULL, 'especiais', 'queijos', 'Gorgonzola com Mel e Nozes', 'Muçarela, queijo gorgonzola, nozes crocantes e fio de mel silvestre', ARRAY['gorgonzola','mel','nozes','mussarela','queijo'], 74.00, true, true, 130),

  -- 3. VEGETARIANAS (7 itens)
  (NULL, 'vegetarianas', 'vegetais', 'Brócolis com Catupiry e Alho', 'Brócolis salteado no alho, muçarela e catupiry original', ARRAY['brocolis','catupiry','alho','mussarela'], 60.00, true, true, 10),
  (NULL, 'vegetarianas', 'vegetais', 'Palmito com Muçarela', 'Palmito pupunha picado, muçarela especial, azeitonas e orégano', ARRAY['palmito','mussarela','azeitona'], 64.00, true, true, 20),
  (NULL, 'vegetarianas', 'vegetais', 'Rúcula com Tomate Seco', 'Muçarela de búfala, rúcula selecionada e tomate seco artesanal', ARRAY['rucula','tomate seco','mussarela'], 64.00, true, true, 30),
  (NULL, 'vegetarianas', 'vegetais', 'Milho com Catupiry', 'Milho verde selecionado, muçarela e cobertura de catupiry', ARRAY['milho','catupiry','mussarela'], 58.00, true, true, 40),
  (NULL, 'vegetarianas', 'vegetais', 'Abobrinha Grelhada com Parmesão', 'Lâminas de abobrinha grelhada no azeite, muçarela e parmesão ralado', ARRAY['abobrinha','parmesao','azeite','mussarela'], 62.00, true, true, 50),
  (NULL, 'vegetarianas', 'vegetais', 'Cogumelos / Shimeji com Cream Cheese', 'Mix de cogumelos e shimeji na manteiga, muçarela e cream cheese', ARRAY['cogumelos','shimeji','cream cheese','mussarela'], 70.00, true, true, 60),
  (NULL, 'vegetarianas', 'vegetais', 'Vegetariana Especial', 'Brócolis, palmito, milho, ervilha, tomate fresco e muçarela', ARRAY['brocolis','palmito','milho','ervilha','tomate','mussarela'], 64.00, true, true, 70),

  -- 4. DOCES (8 itens)
  (NULL, 'doces', 'doces', 'Brigadeiro', 'Chocolate ao leite cremoso coberto com granulado tradicional', ARRAY['chocolate','brigadeiro','granulado'], 58.00, true, true, 10),
  (NULL, 'doces', 'doces', 'Chocolate com Morango', 'Creme de chocolate ao leite com morangos frescos fatiados', ARRAY['chocolate','morango'], 64.00, true, true, 20),
  (NULL, 'doces', 'doces', 'Prestígio', 'Chocolate ao leite cremoso, coco ralado úmido e leite condensado', ARRAY['chocolate','coco','leite condensado'], 60.00, true, true, 30),
  (NULL, 'doces', 'doces', 'Banana com Canela e Leite Condensado', 'Banana nanica fatiada, muçarela leve, açúcar, canela e leite condensado', ARRAY['banana','canela','leite condensado'], 56.00, true, true, 40),
  (NULL, 'doces', 'doces', 'Romeu e Julieta', 'Goiabada cremosa sobre muçarela derretida ou catupiry', ARRAY['goiabada','mussarela','catupiry'], 60.00, true, true, 50),
  (NULL, 'doces', 'doces', 'Nutella com Morango', 'Creme de avelã Nutella original e morangos frescos selecionados', ARRAY['nutella','avela','morango'], 72.00, true, true, 60),
  (NULL, 'doces', 'doces', 'Chocolate Branco com Morango', 'Ganache de chocolate branco nobre e morangos frescos', ARRAY['chocolate branco','morango'], 66.00, true, true, 70),
  (NULL, 'doces', 'doces', 'Confete / M&Ms', 'Chocolate ao leite cremoso coberto com confeitos coloridos', ARRAY['chocolate','confete','mms'], 62.00, true, true, 80),

  -- 5. BORDAS RECHEADAS (6 itens)
  (NULL, 'bordas', 'bordas_adicionais', 'Borda Tradicional', 'Massa tradicional assada sem recheio adicional', ARRAY['tradicional','borda'], 0.00, false, true, 10),
  (NULL, 'bordas', 'bordas_adicionais', 'Borda de Catupiry', 'Borda recheada com requeijão cremoso Catupiry original', ARRAY['catupiry','borda'], 12.00, false, true, 20),
  (NULL, 'bordas', 'bordas_adicionais', 'Borda de Cheddar', 'Borda recheada com queijo cheddar cremoso', ARRAY['cheddar','borda'], 12.00, false, true, 30),
  (NULL, 'bordas', 'bordas_adicionais', 'Borda de Cream Cheese', 'Borda recheada com cream cheese cremoso', ARRAY['cream cheese','borda'], 14.00, false, true, 40),
  (NULL, 'bordas', 'bordas_adicionais', 'Borda de Chocolate', 'Borda recheada com creme de chocolate ao leite', ARRAY['chocolate','borda'], 14.00, false, true, 50),
  (NULL, 'bordas', 'bordas_adicionais', 'Borda de Doce de Leite', 'Borda recheada com doce de leite cremoso', ARRAY['doce de leite','borda'], 13.00, false, true, 60),

  -- 6. BEBIDAS PARA ACOMPANHAR (8 itens)
  (NULL, 'bebidas', 'bebidas', 'Coca-Cola 2L', 'Refrigerante Coca-Cola Original garrafa 2 litros gelada', ARRAY['coca-cola','refrigerante','2l'], 15.00, false, true, 10),
  (NULL, 'bebidas', 'bebidas', 'Coca-Cola Sem Açúcar 2L', 'Refrigerante Coca-Cola Zero Açúcar garrafa 2 litros gelada', ARRAY['coca-cola','zero','refrigerante','2l'], 15.00, false, true, 20),
  (NULL, 'bebidas', 'bebidas', 'Guaraná Antarctica 2L', 'Refrigerante Guaraná Antarctica garrafa 2 litros gelada', ARRAY['guarana','refrigerante','2l'], 13.00, false, true, 30),
  (NULL, 'bebidas', 'bebidas', 'Fanta Laranja 2L', 'Refrigerante Fanta Laranja garrafa 2 litros gelada', ARRAY['fanta','laranja','refrigerante','2l'], 13.00, false, true, 40),
  (NULL, 'bebidas', 'bebidas', 'Refrigerante Lata 350ml', 'Lata 350ml gelada (sabores disponíveis na pizzaria)', ARRAY['refrigerante','lata','350ml'], 6.50, false, true, 50),
  (NULL, 'bebidas', 'bebidas', 'Suco Del Valle 1L', 'Néctar de fruta Del Valle caixa 1 litro gelada', ARRAY['suco','del valle','1l'], 12.00, false, true, 60),
  (NULL, 'bebidas', 'bebidas', 'Água Mineral 500ml', 'Água mineral sem gás garrafa 500ml gelada', ARRAY['agua','mineral','500ml'], 4.50, false, true, 70),
  (NULL, 'bebidas', 'bebidas', 'Cerveja Long Neck', 'Cerveja long neck 330ml bem gelada (+18)', ARRAY['cerveja','long neck'], 11.50, false, true, 80)
ON CONFLICT (secao, nome) WHERE prestador_id IS NULL DO NOTHING;

NOTIFY pgrst, 'reload schema';
