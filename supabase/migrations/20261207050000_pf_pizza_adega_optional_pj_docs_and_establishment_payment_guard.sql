-- =============================================================================
-- Migration: 20261207050000_pf_pizza_adega_optional_pj_docs_and_establishment_payment_guard.sql
-- Feature: PF KYC sem Docs do Local (Pizzas/Adegas) + App Estabelecimento & Trava Gestor (v1.36.0)
-- 100% Idempotente para Homologacao (xqujubbqcfqxkfczbidq) e Producao (bfqidoduceusbqlnrsol)
-- =============================================================================

-- 1. Compatibilidade PF (CPF) em prestador_pizza e prestador_adega:
--    Garante que colunas PJ do local aceitem NULL sem perder dados existentes.
DO $$
DECLARE
  v_tbl text;
  v_col text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['prestador_pizza', 'prestador_adega'] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      FOREACH v_col IN ARRAY ARRAY[
        'cnpj',
        'cnpj_doc_url',
        'inscricao_estadual',
        'inscricao_estadual_doc_url',
        'alvara_funcionamento_url'
      ] LOOP
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = v_tbl
            AND column_name = v_col
            AND is_nullable = 'NO'
        ) THEN
          EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL', v_tbl, v_col);
        END IF;
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- 2. Colunas financeiras e status operacional em public.estabelecimentos
ALTER TABLE public.estabelecimentos
  ADD COLUMN IF NOT EXISTS chave_pix text,
  ADD COLUMN IF NOT EXISTS titular_pix text,
  ADD COLUMN IF NOT EXISTS mp_connected boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mp_user_id text,
  ADD COLUMN IF NOT EXISTS aberto_para_pedidos boolean NOT NULL DEFAULT false;

-- 3. Reforco em public.admin_update_establishment:
--    Somente gestao (Gestor) ou Super Admin/Admin podem alterar dados cadastrais ou financeiros
--    (chave_pix, titular_pix, mp_connected, mp_user_id, cnpj etc.); gerencia recebe gestor_only_forbidden.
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
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_updated public.estabelecimentos%ROWTYPE;
  v_bairros text[] := NULL;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_establishment_gestor(p_estabelecimento_id) OR v_email = 'fepasantander@gmail.com') THEN
    RAISE EXCEPTION 'gestor_only_forbidden: Apenas Gestores do estabelecimento ou Administradores UBT podem editar este cadastro ou dados de pagamento.'
      USING ERRCODE = '42501';
  END IF;

  IF p_patch ? 'bairros_atendidos' AND jsonb_typeof(p_patch->'bairros_atendidos') = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT trim(val)), '{}'::text[])
    INTO v_bairros
    FROM jsonb_array_elements_text(p_patch->'bairros_atendidos') AS t(val)
    WHERE trim(val) <> '';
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
    bairros_atendidos = CASE WHEN v_bairros IS NOT NULL THEN v_bairros ELSE bairros_atendidos END,
    horario_funcionamento = CASE WHEN p_patch ? 'horario_funcionamento' THEN NULLIF(trim(p_patch->>'horario_funcionamento'), '') ELSE horario_funcionamento END,
    chave_pix = CASE WHEN p_patch ? 'chave_pix' THEN NULLIF(trim(p_patch->>'chave_pix'), '') ELSE chave_pix END,
    titular_pix = CASE WHEN p_patch ? 'titular_pix' THEN NULLIF(trim(p_patch->>'titular_pix'), '') ELSE titular_pix END,
    mp_connected = CASE WHEN p_patch ? 'mp_connected' AND (p_patch->>'mp_connected') IN ('true', 'false') THEN (p_patch->>'mp_connected')::boolean ELSE mp_connected END,
    mp_user_id = CASE WHEN p_patch ? 'mp_user_id' THEN NULLIF(trim(p_patch->>'mp_user_id'), '') ELSE mp_user_id END,
    aberto_para_pedidos = CASE WHEN p_patch ? 'aberto_para_pedidos' AND (p_patch->>'aberto_para_pedidos') IN ('true', 'false') THEN (p_patch->>'aberto_para_pedidos')::boolean ELSE aberto_para_pedidos END,
    status = CASE
      WHEN (public.is_admin() OR v_email = 'fepasantander@gmail.com')
        AND p_patch ? 'status'
        AND (p_patch->>'status') IN ('pending', 'active', 'inactive', 'suspended')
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

-- 4. RPC dedicada: public.establishment_set_open_status(p_estabelecimento_id uuid, p_aberto boolean)
--    Acessivel a gestao, gerencia daquele estabelecimento e public.is_admin() / allowlist.
--    Sincroniza aberto_para_pedidos e online em prestador_pizza / prestador_adega quando vinculado.
CREATE OR REPLACE FUNCTION public.establishment_set_open_status(
  p_estabelecimento_id uuid,
  p_aberto boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_can_toggle boolean := false;
  v_est public.estabelecimentos%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_aberto IS NULL THEN
    RAISE EXCEPTION 'invalid_argument: p_aberto nao pode ser nulo' USING ERRCODE = '22023';
  END IF;

  IF public.is_admin() OR v_email = 'fepasantander@gmail.com' THEN
    v_can_toggle := true;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = v_caller
        AND em.ativo = true
        AND em.role IN ('gestao', 'gerencia')
    ) INTO v_can_toggle;
  END IF;

  IF NOT v_can_toggle THEN
    RAISE EXCEPTION 'permission_denied: apenas Gestao, Gerencia ou Admin podem abrir/fechar o estabelecimento para pedidos.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.estabelecimentos
  SET
    aberto_para_pedidos = p_aberto,
    updated_at = now()
  WHERE id = p_estabelecimento_id
  RETURNING * INTO v_est;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- Sincroniza online nas tabelas operacionais vinculadas ao owner_user_id (quando existir)
  IF v_est.owner_user_id IS NOT NULL THEN
    IF lower(coalesce(v_est.categoria_principal, '')) IN ('pizzas', 'pizza', 'pizzaria') THEN
      UPDATE public.prestador_pizza
      SET online = p_aberto, updated_at = now()
      WHERE user_id = v_est.owner_user_id;
    ELSIF lower(coalesce(v_est.categoria_principal, '')) IN ('adegas', 'adega') THEN
      UPDATE public.prestador_adega
      SET online = p_aberto, updated_at = now()
      WHERE user_id = v_est.owner_user_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_est.id,
    'nome_fantasia', v_est.nome_fantasia,
    'categoria_principal', v_est.categoria_principal,
    'aberto_para_pedidos', v_est.aberto_para_pedidos,
    'owner_user_id', v_est.owner_user_id,
    'updated_at', v_est.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.establishment_set_open_status(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.establishment_set_open_status(uuid, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.establishment_set_open_status(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
