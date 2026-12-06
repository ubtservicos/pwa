-- =============================================================================
-- UBT SERVIÇOS — v1.33.1: SUPORTE A BAIRROS_ATENDIDOS EM admin_update_establishment
-- + RPC admin_search_users_for_establishment (SEGURA POR ESCOPO DE ESTABELECIMENTO)
-- =============================================================================

-- 1) Evolui admin_update_establishment para também persistir bairros_atendidos (text[])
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
  v_bairros text[] := NULL;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_establishment_gestor(p_estabelecimento_id) THEN
    RAISE EXCEPTION 'gestor_only_forbidden: Apenas Gestores do estabelecimento ou Administradores UBT podem editar este cadastro.'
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

-- 2) Busca segura de usuários para vínculo em um estabelecimento (restrita a gestao/gerencia/admin)
CREATE OR REPLACE FUNCTION public.admin_search_users_for_establishment(
  p_query text,
  p_estabelecimento_id uuid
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
  v_q text := trim(COALESCE(p_query, ''));
  v_digits text := regexp_replace(v_q, '\D', '', 'g');
  v_result jsonb;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_admin THEN
    SELECT em.role
    INTO v_caller_role
    FROM public.estabelecimento_memberships em
    WHERE em.estabelecimento_id = p_estabelecimento_id
      AND em.user_id = v_caller
      AND em.ativo = true
    LIMIT 1;

    IF v_caller_role IS NULL OR v_caller_role NOT IN ('gestao', 'gerencia') THEN
      RAISE EXCEPTION 'permission_denied: Apenas Gestão ou Gerência podem buscar usuários para vincular.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF length(v_q) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'nome', sub.nome,
        'email', sub.email,
        'cpf_masked', sub.cpf_masked,
        'already_in_this_establishment', sub.current_role IS NOT NULL,
        'current_role', sub.current_role
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT
      au.id,
      COALESCE(NULLIF(trim(p.name), ''), NULLIF(trim(u.nome), ''), split_part(COALESCE(au.email, ''), '@', 1), 'Usuário') AS nome,
      COALESCE(au.email, NULLIF(trim(u.email), ''), NULLIF(trim(p.email), ''), '') AS email,
      CASE
        WHEN length(regexp_replace(COALESCE(p.cpf, u.cpf, ''), '\D', '', 'g')) = 11
          THEN '***.' || substr(regexp_replace(COALESCE(p.cpf, u.cpf, ''), '\D', '', 'g'), 4, 3) || '.' || substr(regexp_replace(COALESCE(p.cpf, u.cpf, ''), '\D', '', 'g'), 7, 3) || '-**'
        ELSE NULL
      END AS cpf_masked,
      em.role AS current_role
    FROM auth.users au
    LEFT JOIN public.profiles p ON p.id = au.id
    LEFT JOIN public.usuarios u ON u.id = au.id
    LEFT JOIN public.estabelecimento_memberships em
      ON em.estabelecimento_id = p_estabelecimento_id
     AND em.user_id = au.id
    WHERE (
      COALESCE(au.email, '') ILIKE '%' || v_q || '%'
      OR COALESCE(p.name, '') ILIKE '%' || v_q || '%'
      OR COALESCE(u.nome, '') ILIKE '%' || v_q || '%'
      OR (length(v_digits) >= 3 AND regexp_replace(COALESCE(p.cpf, u.cpf, ''), '\D', '', 'g') LIKE '%' || v_digits || '%')
    )
    ORDER BY
      CASE WHEN lower(COALESCE(au.email, '')) = lower(v_q) THEN 0 ELSE 1 END,
      COALESCE(p.name, u.nome, au.email) ASC
    LIMIT 15
  ) sub;

  RETURN v_result;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_search_users_for_establishment(text, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
