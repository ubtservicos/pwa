-- =============================================================================
-- UBT SERVIÇOS — v1.33.0: CLASSE ESTABELECIMENTOS (PJ), HIERARQUIA DE MEMBROS,
-- TRAVAS DE GESTOR E RASTREIO REAL DE APADRINHAMENTO
-- =============================================================================
-- Zero alteração em associations, association_memberships e verticais ativas.
-- 1. Cria public.estabelecimentos com código único automático e índice único de CNPJ.
-- 2. Cria public.estabelecimento_memberships com hierarquia estrita (gestao > gerencia > colaborador/prestador).
-- 3. Cria public.estabelecimento_apadrinhamentos + colunas indicado_por_estabelecimento_id
--    em public.waitlist e public.profiles.
-- 4. Cria RPCs SECURITY DEFINER: is_establishment_gestor, admin_list_establishment_collaborators,
--    admin_upsert_establishment_membership, admin_remove_establishment_membership,
--    admin_update_establishment, admin_delete_establishment, resolve_establishment_referral_code,
--    admin_get_establishment_marketing_stats e register_pending_estabelecimento_from_signup.
-- 5. Evolui get_my_access_context() adicionando establishment_memberships sem alterar memberships.
-- 6. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) Tabela principal public.estabelecimentos
CREATE TABLE IF NOT EXISTS public.estabelecimentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome_fantasia text NOT NULL,
  razao_social text,
  cnpj text NOT NULL,
  inscricao_estadual text,
  categoria_principal text,
  descricao text,
  telefone text,
  whatsapp text,
  email_comercial text,
  responsavel_legal_nome text,
  responsavel_legal_cpf text,
  responsavel_legal_email text,
  responsavel_legal_telefone text,
  cep text,
  rua text,
  numero text,
  complemento text,
  bairro text,
  cidade text NOT NULL DEFAULT 'Ubatuba',
  estado text NOT NULL DEFAULT 'SP',
  latitude double precision,
  longitude double precision,
  bairros_atendidos text[] NOT NULL DEFAULT '{}'::text[],
  horario_funcionamento text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'inactive', 'suspended')),
  codigo_apadrinhamento text NOT NULL UNIQUE,
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_estabelecimentos_cnpj_norm_unique
  ON public.estabelecimentos (regexp_replace(cnpj, '\D', '', 'g'))
  WHERE regexp_replace(cnpj, '\D', '', 'g') <> '';

CREATE INDEX IF NOT EXISTS idx_estabelecimentos_status
  ON public.estabelecimentos (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_estabelecimentos_owner
  ON public.estabelecimentos (owner_user_id);

-- Geração automática de codigo_apadrinhamento único no BEFORE INSERT
CREATE OR REPLACE FUNCTION public.trg_fn_estabelecimentos_generate_ref_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base text;
  v_candidate text;
  v_attempt int := 0;
BEGIN
  IF NEW.codigo_apadrinhamento IS NOT NULL AND length(trim(NEW.codigo_apadrinhamento)) >= 3 THEN
    NEW.codigo_apadrinhamento := lower(regexp_replace(trim(NEW.codigo_apadrinhamento), '[^a-zA-Z0-9_-]+', '-', 'g'));
    NEW.codigo_apadrinhamento := trim(both '-' from NEW.codigo_apadrinhamento);
    RETURN NEW;
  END IF;

  v_base := lower(COALESCE(NULLIF(trim(NEW.nome_fantasia), ''), NULLIF(trim(NEW.razao_social), ''), 'estabelecimento'));
  v_base := translate(v_base, 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from left(v_base, 24));
  IF v_base = '' THEN
    v_base := 'estab';
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    v_candidate := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    IF NOT EXISTS (SELECT 1 FROM public.estabelecimentos e WHERE e.codigo_apadrinhamento = v_candidate) THEN
      NEW.codigo_apadrinhamento := v_candidate;
      EXIT;
    END IF;
    IF v_attempt >= 10 THEN
      NEW.codigo_apadrinhamento := 'estab-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
      EXIT;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_estabelecimentos_generate_ref_code ON public.estabelecimentos;
CREATE TRIGGER trg_estabelecimentos_generate_ref_code
  BEFORE INSERT ON public.estabelecimentos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_estabelecimentos_generate_ref_code();

-- 2) Tabela de vínculos e hierarquia public.estabelecimento_memberships
CREATE TABLE IF NOT EXISTS public.estabelecimento_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estabelecimento_id uuid NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('gestao', 'gerencia', 'colaborador', 'prestador')),
  ativo boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (estabelecimento_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_estab_memberships_estab
  ON public.estabelecimento_memberships (estabelecimento_id, ativo, role);

CREATE INDEX IF NOT EXISTS idx_estab_memberships_user
  ON public.estabelecimento_memberships (user_id, ativo);

-- 3) Helpers SECURITY DEFINER de autorização para Estabelecimentos
CREATE OR REPLACE FUNCTION public.is_establishment_member(p_estabelecimento_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.is_admin(), false)
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = auth.uid()
        AND em.ativo = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_establishment_gestor(p_estabelecimento_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.is_admin(), false)
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = auth.uid()
        AND em.role = 'gestao'
        AND em.ativo = true
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_establishment_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_establishment_gestor(uuid) TO authenticated;

-- RLS em public.estabelecimentos
ALTER TABLE public.estabelecimentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "estabelecimentos_select_authorized" ON public.estabelecimentos;
CREATE POLICY "estabelecimentos_select_authorized"
  ON public.estabelecimentos FOR SELECT
  TO authenticated
  USING (public.is_admin() OR public.is_establishment_member(id));

DROP POLICY IF EXISTS "estabelecimentos_insert_admin" ON public.estabelecimentos;
CREATE POLICY "estabelecimentos_insert_admin"
  ON public.estabelecimentos FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "estabelecimentos_update_gestor_only" ON public.estabelecimentos;
CREATE POLICY "estabelecimentos_update_gestor_only"
  ON public.estabelecimentos FOR UPDATE
  TO authenticated
  USING (public.is_establishment_gestor(id))
  WITH CHECK (public.is_establishment_gestor(id));

DROP POLICY IF EXISTS "estabelecimentos_delete_gestor_only" ON public.estabelecimentos;
CREATE POLICY "estabelecimentos_delete_gestor_only"
  ON public.estabelecimentos FOR DELETE
  TO authenticated
  USING (public.is_establishment_gestor(id));

-- RLS em public.estabelecimento_memberships
ALTER TABLE public.estabelecimento_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "estab_memberships_select_authorized" ON public.estabelecimento_memberships;
CREATE POLICY "estab_memberships_select_authorized"
  ON public.estabelecimento_memberships FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR user_id = auth.uid()
    OR public.is_establishment_member(estabelecimento_id)
  );

DROP POLICY IF EXISTS "estab_memberships_write_admin" ON public.estabelecimento_memberships;
CREATE POLICY "estab_memberships_write_admin"
  ON public.estabelecimento_memberships FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4) Rastreio real de apadrinhamentos de Estabelecimentos
ALTER TABLE public.waitlist
  ADD COLUMN IF NOT EXISTS indicado_por_estabelecimento_id uuid REFERENCES public.estabelecimentos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tipo_entidade text;

CREATE INDEX IF NOT EXISTS idx_waitlist_indicado_estab
  ON public.waitlist (indicado_por_estabelecimento_id)
  WHERE indicado_por_estabelecimento_id IS NOT NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS indicado_por_estabelecimento_id uuid REFERENCES public.estabelecimentos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_indicado_estab
  ON public.profiles (indicado_por_estabelecimento_id)
  WHERE indicado_por_estabelecimento_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.estabelecimento_apadrinhamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estabelecimento_id uuid NOT NULL REFERENCES public.estabelecimentos(id) ON DELETE CASCADE,
  waitlist_id uuid REFERENCES public.waitlist(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  codigo_usado text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_estab_apadrinhamentos_estab_date
  ON public.estabelecimento_apadrinhamentos (estabelecimento_id, created_at DESC);

ALTER TABLE public.estabelecimento_apadrinhamentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "estab_apadrinhamentos_select_authorized" ON public.estabelecimento_apadrinhamentos;
CREATE POLICY "estab_apadrinhamentos_select_authorized"
  ON public.estabelecimento_apadrinhamentos FOR SELECT
  TO authenticated
  USING (public.is_admin() OR public.is_establishment_member(estabelecimento_id));

DROP POLICY IF EXISTS "estab_apadrinhamentos_insert_public" ON public.estabelecimento_apadrinhamentos;
CREATE POLICY "estab_apadrinhamentos_insert_public"
  ON public.estabelecimento_apadrinhamentos FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- 5) RPCs SECURITY DEFINER de Hierarquia, Gestão, Cadastro e Marketing

-- 5.1) Listar colaboradores de um estabelecimento (isolado por estabelecimento)
CREATE OR REPLACE FUNCTION public.admin_list_establishment_collaborators(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_member(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'forbidden_establishment_access' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', em.id,
        'estabelecimento_id', em.estabelecimento_id,
        'user_id', em.user_id,
        'role', em.role,
        'ativo', em.ativo,
        'created_at', em.created_at,
        'updated_at', em.updated_at,
        'nome', COALESCE(NULLIF(trim(p.name), ''), NULLIF(trim(u.nome), ''), split_part(COALESCE(au.email, ''), '@', 1), 'Usuário'),
        'email', COALESCE(NULLIF(trim(p.email), ''), NULLIF(trim(u.email), ''), au.email, ''),
        'telefone', COALESCE(NULLIF(trim(p.phone), ''), NULLIF(trim(u.telefone), ''), ''),
        'cpf', COALESCE(NULLIF(trim(p.cpf), ''), NULLIF(trim(u.cpf), ''), '')
      )
      ORDER BY
        CASE em.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        em.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM public.estabelecimento_memberships em
  LEFT JOIN auth.users au ON au.id = em.user_id
  LEFT JOIN public.profiles p ON p.id = em.user_id
  LEFT JOIN public.usuarios u ON u.id = em.user_id
  WHERE em.estabelecimento_id = p_estabelecimento_id;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_list_establishment_collaborators(uuid) TO authenticated;

-- 5.2) Upsert de vínculo respeitando hierarquia estrita (gestao > gerencia > colaborador/prestador)
CREATE OR REPLACE FUNCTION public.admin_upsert_establishment_membership(
  p_estabelecimento_id uuid,
  p_email_or_user_id text,
  p_role text,
  p_ativo boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_is_admin boolean := COALESCE(public.is_admin(), false);
  v_caller_role text := NULL;
  v_target_role text := lower(trim(COALESCE(p_role, '')));
  v_target_uid uuid := NULL;
  v_existing_role text := NULL;
  v_other_gestores int := 0;
  v_row public.estabelecimento_memberships%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_target_role NOT IN ('gestao', 'gerencia', 'colaborador', 'prestador') THEN
    RAISE EXCEPTION 'invalid_role: Cargo inválido (%).', v_target_role USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_admin THEN
    SELECT em.role
    INTO v_caller_role
    FROM public.estabelecimento_memberships em
    WHERE em.estabelecimento_id = p_estabelecimento_id
      AND em.user_id = v_caller
      AND em.ativo = true
    LIMIT 1;

    IF v_caller_role IS NULL OR v_caller_role IN ('colaborador', 'prestador') THEN
      RAISE EXCEPTION 'permission_denied: Seu cargo não possui permissão de escrita em colaboradores.'
        USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'gerencia' AND v_target_role NOT IN ('colaborador', 'prestador') THEN
      RAISE EXCEPTION 'permission_denied: Gerência pode gerenciar apenas Colaborador e Prestador.'
        USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'gestao' AND v_target_role = 'gestao' THEN
      RAISE EXCEPTION 'permission_denied: Apenas administradores UBT podem atribuir cargo de Gestão.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Resolver usuário alvo por UUID ou e-mail
  IF trim(COALESCE(p_email_or_user_id, '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT au.id INTO v_target_uid FROM auth.users au WHERE au.id = trim(p_email_or_user_id)::uuid LIMIT 1;
  ELSE
    SELECT au.id INTO v_target_uid FROM auth.users au WHERE lower(au.email) = lower(trim(COALESCE(p_email_or_user_id, ''))) LIMIT 1;
  END IF;

  IF v_target_uid IS NULL THEN
    RAISE EXCEPTION 'target_user_not_found: Usuário não localizado na plataforma.' USING ERRCODE = 'P0002';
  END IF;

  SELECT em.role
  INTO v_existing_role
  FROM public.estabelecimento_memberships em
  WHERE em.estabelecimento_id = p_estabelecimento_id
    AND em.user_id = v_target_uid
  LIMIT 1;

  IF NOT v_is_admin THEN
    IF v_caller_role = 'gerencia' AND v_existing_role IN ('gestao', 'gerencia') THEN
      RAISE EXCEPTION 'permission_denied: Gerência não pode alterar usuários de Gestão ou Gerência.'
        USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'gestao' AND v_target_uid = v_caller AND (v_target_role <> 'gestao' OR NOT COALESCE(p_ativo, true)) THEN
      SELECT count(*)
      INTO v_other_gestores
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.role = 'gestao'
        AND em.ativo = true
        AND em.user_id <> v_caller;

      IF v_other_gestores = 0 THEN
        RAISE EXCEPTION 'cannot_demote_sole_gestor: Não é possível rebaixar ou desativar o único Gestor do estabelecimento.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.estabelecimento_memberships (
    estabelecimento_id, user_id, role, ativo, created_by, updated_at
  ) VALUES (
    p_estabelecimento_id, v_target_uid, v_target_role, COALESCE(p_ativo, true), v_caller, now()
  )
  ON CONFLICT (estabelecimento_id, user_id)
  DO UPDATE SET
    role = EXCLUDED.role,
    ativo = EXCLUDED.ativo,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_upsert_establishment_membership(uuid, text, text, boolean) TO authenticated;

-- 5.3) Remoção de vínculo respeitando a mesma hierarquia
CREATE OR REPLACE FUNCTION public.admin_remove_establishment_membership(p_membership_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_is_admin boolean := COALESCE(public.is_admin(), false);
  v_target public.estabelecimento_memberships%ROWTYPE;
  v_caller_role text := NULL;
  v_other_gestores int := 0;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target
  FROM public.estabelecimento_memberships
  WHERE id = p_membership_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'membership_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_is_admin THEN
    SELECT em.role INTO v_caller_role
    FROM public.estabelecimento_memberships em
    WHERE em.estabelecimento_id = v_target.estabelecimento_id
      AND em.user_id = v_caller
      AND em.ativo = true
    LIMIT 1;

    IF v_caller_role IS NULL OR v_caller_role IN ('colaborador', 'prestador') THEN
      RAISE EXCEPTION 'permission_denied: Seu cargo não pode remover colaboradores.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'gerencia' AND v_target.role NOT IN ('colaborador', 'prestador') THEN
      RAISE EXCEPTION 'permission_denied: Gerência pode remover apenas Colaborador e Prestador.' USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'gestao' AND v_target.role = 'gestao' THEN
      SELECT count(*)
      INTO v_other_gestores
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = v_target.estabelecimento_id
        AND em.role = 'gestao'
        AND em.ativo = true
        AND em.id <> v_target.id;

      IF v_other_gestores = 0 OR v_target.user_id <> v_caller THEN
        RAISE EXCEPTION 'permission_denied: Remoção de cargo Gestão restrita a administradores UBT.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  DELETE FROM public.estabelecimento_memberships WHERE id = p_membership_id;

  RETURN jsonb_build_object('deleted', true, 'id', p_membership_id);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_remove_establishment_membership(uuid) TO authenticated;

-- 5.4) Edição de estabelecimento — EXCLUSIVA para Gestor ou Admin UBT
CREATE OR REPLACE FUNCTION public.admin_update_establishment(
  p_estabelecimento_id uuid,
  p_patch jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_updated public.estabelecimentos%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_gestor(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'gestor_only_forbidden: Apenas Gestores do estabelecimento ou Administradores UBT podem editar este cadastro.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.estabelecimentos
  SET
    nome_fantasia = COALESCE(NULLIF(trim(p_patch->>'nome_fantasia'), ''), nome_fantasia),
    razao_social = CASE WHEN p_patch ? 'razao_social' THEN NULLIF(trim(p_patch->>'razao_social'), '') ELSE razao_social END,
    inscricao_estadual = CASE WHEN p_patch ? 'inscricao_estadual' THEN NULLIF(trim(p_patch->>'inscricao_estadual'), '') ELSE inscricao_estadual END,
    categoria_principal = CASE WHEN p_patch ? 'categoria_principal' THEN NULLIF(trim(p_patch->>'categoria_principal'), '') ELSE categoria_principal END,
    descricao = CASE WHEN p_patch ? 'descricao' THEN NULLIF(trim(p_patch->>'descricao'), '') ELSE descricao END,
    telefone = CASE WHEN p_patch ? 'telefone' THEN NULLIF(trim(p_patch->>'telefone'), '') ELSE telefone END,
    whatsapp = CASE WHEN p_patch ? 'whatsapp' THEN NULLIF(trim(p_patch->>'whatsapp'), '') ELSE whatsapp END,
    email_comercial = CASE WHEN p_patch ? 'email_comercial' THEN NULLIF(trim(p_patch->>'email_comercial'), '') ELSE email_comercial END,
    responsavel_legal_nome = CASE WHEN p_patch ? 'responsavel_legal_nome' THEN NULLIF(trim(p_patch->>'responsavel_legal_nome'), '') ELSE responsavel_legal_nome END,
    responsavel_legal_cpf = CASE WHEN p_patch ? 'responsavel_legal_cpf' THEN NULLIF(trim(p_patch->>'responsavel_legal_cpf'), '') ELSE responsavel_legal_cpf END,
    responsavel_legal_email = CASE WHEN p_patch ? 'responsavel_legal_email' THEN NULLIF(trim(p_patch->>'responsavel_legal_email'), '') ELSE responsavel_legal_email END,
    responsavel_legal_telefone = CASE WHEN p_patch ? 'responsavel_legal_telefone' THEN NULLIF(trim(p_patch->>'responsavel_legal_telefone'), '') ELSE responsavel_legal_telefone END,
    cep = CASE WHEN p_patch ? 'cep' THEN NULLIF(trim(p_patch->>'cep'), '') ELSE cep END,
    rua = CASE WHEN p_patch ? 'rua' THEN NULLIF(trim(p_patch->>'rua'), '') ELSE rua END,
    numero = CASE WHEN p_patch ? 'numero' THEN NULLIF(trim(p_patch->>'numero'), '') ELSE numero END,
    complemento = CASE WHEN p_patch ? 'complemento' THEN NULLIF(trim(p_patch->>'complemento'), '') ELSE complemento END,
    bairro = CASE WHEN p_patch ? 'bairro' THEN NULLIF(trim(p_patch->>'bairro'), '') ELSE bairro END,
    cidade = COALESCE(NULLIF(trim(p_patch->>'cidade'), ''), cidade),
    estado = COALESCE(NULLIF(trim(p_patch->>'estado'), ''), estado),
    horario_funcionamento = CASE WHEN p_patch ? 'horario_funcionamento' THEN NULLIF(trim(p_patch->>'horario_funcionamento'), '') ELSE horario_funcionamento END,
    status = CASE
      WHEN public.is_admin() AND p_patch ? 'status' AND (p_patch->>'status') IN ('pending', 'active', 'inactive', 'suspended')
        THEN p_patch->>'status'
      ELSE status
    END,
    updated_at = now()
  WHERE id = p_estabelecimento_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  RETURN to_jsonb(v_updated);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_update_establishment(uuid, jsonb) TO authenticated;

-- 5.5) Exclusão de estabelecimento — EXCLUSIVA para Gestor ou Admin UBT
CREATE OR REPLACE FUNCTION public.admin_delete_establishment(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_gestor(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'gestor_only_forbidden: Apenas Gestores do estabelecimento ou Administradores UBT podem excluir este cadastro.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.estabelecimentos WHERE id = p_estabelecimento_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('deleted', true, 'id', p_estabelecimento_id);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_delete_establishment(uuid) TO authenticated;

-- 5.6) Resolução pública segura do código de apadrinhamento de Estabelecimento (zero dados privados)
CREATE OR REPLACE FUNCTION public.resolve_establishment_referral_code(p_code text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'found', true,
        'id', e.id,
        'nome_fantasia', e.nome_fantasia,
        'codigo_apadrinhamento', e.codigo_apadrinhamento
      )
      FROM public.estabelecimentos e
      WHERE lower(e.codigo_apadrinhamento) = lower(trim(COALESCE(p_code, '')))
        AND e.status IN ('active', 'pending')
      LIMIT 1
    ),
    jsonb_build_object('found', false)
  );
$$;

GRANT EXECUTE ON FUNCTION public.resolve_establishment_referral_code(text) TO anon, authenticated;

-- 5.7) Estatísticas reais de apadrinhamento para a aba Marketing (zero mocks)
CREATE OR REPLACE FUNCTION public.admin_get_establishment_marketing_stats(p_estabelecimento_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_code text;
  v_total bigint := 0;
  v_7d bigint := 0;
  v_30d bigint := 0;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_member(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'forbidden_establishment_access' USING ERRCODE = '42501';
  END IF;

  SELECT e.codigo_apadrinhamento
  INTO v_code
  FROM public.estabelecimentos e
  WHERE e.id = p_estabelecimento_id
  LIMIT 1;

  WITH all_refs AS (
    SELECT
      COALESCE(ea.user_id::text, ea.waitlist_id::text, ea.id::text) AS ref_key,
      ea.created_at AS ref_at
    FROM public.estabelecimento_apadrinhamentos ea
    WHERE ea.estabelecimento_id = p_estabelecimento_id

    UNION

    SELECT
      COALESCE(w.user_id::text, w.id::text) AS ref_key,
      COALESCE(w.created_at_utc, now()) AS ref_at
    FROM public.waitlist w
    WHERE w.indicado_por_estabelecimento_id = p_estabelecimento_id

    UNION

    SELECT
      p.id::text AS ref_key,
      COALESCE(p.created_at, now()) AS ref_at
    FROM public.profiles p
    WHERE p.indicado_por_estabelecimento_id = p_estabelecimento_id
  ),
  dedup AS (
    SELECT ref_key, min(ref_at) AS first_at
    FROM all_refs
    GROUP BY ref_key
  )
  SELECT
    count(*),
    count(*) FILTER (WHERE first_at >= now() - interval '7 days'),
    count(*) FILTER (WHERE first_at >= now() - interval '30 days')
  INTO v_total, v_7d, v_30d
  FROM dedup;

  RETURN jsonb_build_object(
    'estabelecimento_id', p_estabelecimento_id,
    'codigo_apadrinhamento', v_code,
    'total', COALESCE(v_total, 0),
    'ultimos_7_dias', COALESCE(v_7d, 0),
    'ultimos_30_dias', COALESCE(v_30d, 0)
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_get_establishment_marketing_stats(uuid) TO authenticated;

-- 5.8) Fluxo controlado de cadastro pendente de Estabelecimento vindo da Home
CREATE OR REPLACE FUNCTION public.register_pending_estabelecimento_from_signup(
  p_nome_fantasia text,
  p_razao_social text,
  p_cnpj text,
  p_responsavel_nome text,
  p_responsavel_cpf text,
  p_email text,
  p_telefone text,
  p_owner_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_clean_cnpj text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_existing public.estabelecimentos%ROWTYPE;
  v_created public.estabelecimentos%ROWTYPE;
BEGIN
  IF length(v_clean_cnpj) <> 14 THEN
    RAISE EXCEPTION 'invalid_cnpj' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing
  FROM public.estabelecimentos e
  WHERE regexp_replace(e.cnpj, '\D', '', 'g') = v_clean_cnpj
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'codigo_apadrinhamento', v_existing.codigo_apadrinhamento,
      'status', v_existing.status,
      'already_exists', true
    );
  END IF;

  INSERT INTO public.estabelecimentos (
    nome_fantasia,
    razao_social,
    cnpj,
    telefone,
    whatsapp,
    email_comercial,
    responsavel_legal_nome,
    responsavel_legal_cpf,
    responsavel_legal_email,
    responsavel_legal_telefone,
    status,
    owner_user_id
  ) VALUES (
    COALESCE(NULLIF(trim(p_nome_fantasia), ''), NULLIF(trim(p_razao_social), ''), 'Estabelecimento UBT'),
    NULLIF(trim(p_razao_social), ''),
    trim(p_cnpj),
    NULLIF(trim(p_telefone), ''),
    NULLIF(trim(p_telefone), ''),
    NULLIF(lower(trim(p_email)), ''),
    NULLIF(trim(p_responsavel_nome), ''),
    NULLIF(regexp_replace(COALESCE(p_responsavel_cpf, ''), '\D', '', 'g'), ''),
    NULLIF(lower(trim(p_email)), ''),
    NULLIF(trim(p_telefone), ''),
    'pending',
    p_owner_user_id
  )
  RETURNING * INTO v_created;

  IF p_owner_user_id IS NOT NULL THEN
    INSERT INTO public.estabelecimento_memberships (
      estabelecimento_id, user_id, role, ativo, created_by
    ) VALUES (
      v_created.id, p_owner_user_id, 'gestao', true, p_owner_user_id
    )
    ON CONFLICT (estabelecimento_id, user_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'id', v_created.id,
    'codigo_apadrinhamento', v_created.codigo_apadrinhamento,
    'status', v_created.status,
    'already_exists', false
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.register_pending_estabelecimento_from_signup(
  text, text, text, text, text, text, text, uuid
) TO anon, authenticated;

-- 6) Evoluir get_my_access_context() adicionando establishment_memberships sem alterar memberships
CREATE OR REPLACE FUNCTION public.get_my_access_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_auth_email text := lower(COALESCE(auth.jwt()->>'email', ''));
  v_u record;
  v_is_cnpj boolean := false;
  v_global_role text := 'usuario';
  v_memberships jsonb := '[]'::jsonb;
  v_estab_memberships jsonb := '[]'::jsonb;
  v_pending_unlinks jsonb := '[]'::jsonb;
  v_has_admin_membership boolean := false;
  v_has_estab_admin_membership boolean := false;
  v_has_admin_access boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'user_id', NULL,
      'email', NULL,
      'nome', NULL,
      'tipo_pessoa', 'PF',
      'is_cnpj', false,
      'global_role', 'usuario',
      'has_admin_access', false,
      'has_app_access', true,
      'memberships', '[]'::jsonb,
      'establishment_memberships', '[]'::jsonb,
      'pending_unlink_requests', '[]'::jsonb
    );
  END IF;

  SELECT
    u.id,
    COALESCE(NULLIF(trim(u.email), ''), v_auth_email) AS email,
    COALESCE(NULLIF(trim(u.nome), ''), NULLIF(trim(u.razao_social), ''), split_part(COALESCE(u.email, v_auth_email), '@', 1), 'Usuário') AS nome,
    u.tipo_pessoa,
    u.cnpj,
    u.role,
    u.metadata
  INTO v_u
  FROM public.usuarios u
  WHERE u.id = v_uid
  LIMIT 1;

  IF NOT FOUND THEN
    IF v_auth_email = '' THEN
      SELECT lower(email) INTO v_auth_email FROM auth.users WHERE id = auth.uid();
    END IF;
    v_global_role := CASE WHEN v_auth_email = 'ubt.servicos@gmail.com' THEN 'super_admin' ELSE 'usuario' END;
    RETURN jsonb_build_object(
      'user_id', v_uid,
      'email', NULLIF(v_auth_email, ''),
      'nome', split_part(COALESCE(v_auth_email, 'usuario'), '@', 1),
      'tipo_pessoa', 'PF',
      'is_cnpj', false,
      'global_role', v_global_role,
      'has_admin_access', v_global_role <> 'usuario',
      'has_app_access', true,
      'memberships', '[]'::jsonb,
      'establishment_memberships', '[]'::jsonb,
      'pending_unlink_requests', '[]'::jsonb
    );
  END IF;

  v_is_cnpj := (
    upper(COALESCE(v_u.tipo_pessoa, '')) = 'PJ'
    OR NULLIF(trim(COALESCE(v_u.cnpj, '')), '') IS NOT NULL
    OR lower(COALESCE(v_u.metadata->>'tipo_cadastro', '')) = 'pj'
  );

  v_global_role := CASE
    WHEN lower(COALESCE(v_u.email, '')) = 'ubt.servicos@gmail.com' THEN 'super_admin'
    ELSE public.normalize_global_role(v_u.role)
  END;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', m.id,
        'associacao_id', m.associacao_id,
        'associacao_nome', COALESCE(NULLIF(trim(a.nome), ''), a.name, 'Associação'),
        'categoria', public.normalize_association_categoria(m.categoria),
        'role', m.role
      )
      ORDER BY
        CASE m.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        COALESCE(NULLIF(trim(a.nome), ''), a.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_memberships
  FROM public.association_memberships m
  JOIN public.associations a ON a.id = m.associacao_id
  WHERE m.user_id = v_u.id
    AND m.is_active = true
    AND m.associacao_id IS NOT NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', em.id,
        'estabelecimento_id', em.estabelecimento_id,
        'estabelecimento_nome', e.nome_fantasia,
        'codigo_apadrinhamento', e.codigo_apadrinhamento,
        'status', e.status,
        'role', em.role
      )
      ORDER BY
        CASE em.role WHEN 'gestao' THEN 1 WHEN 'gerencia' THEN 2 WHEN 'colaborador' THEN 3 ELSE 4 END,
        e.nome_fantasia ASC
    ),
    '[]'::jsonb
  )
  INTO v_estab_memberships
  FROM public.estabelecimento_memberships em
  JOIN public.estabelecimentos e ON e.id = em.estabelecimento_id
  WHERE em.user_id = v_u.id
    AND em.ativo = true;

  SELECT EXISTS (
    SELECT 1
    FROM public.association_memberships m
    WHERE m.user_id = v_u.id
      AND m.is_active = true
      AND m.associacao_id IS NOT NULL
      AND m.role IN ('gestao', 'gerencia', 'colaborador')
  )
  INTO v_has_admin_membership;

  SELECT EXISTS (
    SELECT 1
    FROM public.estabelecimento_memberships em
    WHERE em.user_id = v_u.id
      AND em.ativo = true
      AND em.role IN ('gestao', 'gerencia', 'colaborador')
  )
  INTO v_has_estab_admin_membership;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'current_membership_id', r.current_membership_id,
        'current_associacao_id', r.current_associacao_id,
        'current_associacao_nome', COALESCE(NULLIF(trim(ac.nome), ''), ac.name),
        'target_associacao_id', r.target_associacao_id,
        'target_associacao_nome', COALESCE(NULLIF(trim(atg.nome), ''), atg.name),
        'categoria', r.categoria,
        'reason', r.reason,
        'status', r.status,
        'created_at', r.created_at
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_pending_unlinks
  FROM public.association_unlink_requests r
  LEFT JOIN public.associations ac ON ac.id = r.current_associacao_id
  LEFT JOIN public.associations atg ON atg.id = r.target_associacao_id
  WHERE r.user_id = v_u.id
    AND r.status = 'pendente';

  v_has_admin_access := (v_global_role <> 'usuario') OR v_has_admin_membership OR v_has_estab_admin_membership;

  RETURN jsonb_build_object(
    'user_id', v_u.id,
    'email', v_u.email,
    'nome', v_u.nome,
    'tipo_pessoa', CASE WHEN v_is_cnpj THEN 'PJ' ELSE 'PF' END,
    'is_cnpj', v_is_cnpj,
    'global_role', v_global_role,
    'has_admin_access', v_has_admin_access,
    'has_app_access', NOT v_is_cnpj,
    'memberships', v_memberships,
    'establishment_memberships', v_estab_memberships,
    'pending_unlink_requests', v_pending_unlinks
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_my_access_context() TO authenticated;

NOTIFY pgrst, 'reload schema';
