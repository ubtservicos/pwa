-- ============================================================================
-- MIGRATION: 20261204120000_utf8_agenda_cleanup_and_superadmin_profile_edit.sql
-- Pacote Operacional e UX (v1.18.0-ux-errors-menu-utf8-and-superadmin-edit)
--
-- 1. Correção definitiva de UTF-8 (U+FFFD / mojibake) e remoção de duplicatas
--    em public.coco_agenda_bairros + índice único (dia_semana, bairro_nome).
-- 2. RPCs SECURITY DEFINER restritas estritamente a is_strict_super_admin():
--    - public.superadmin_update_entidade_details(p_user_id uuid, p_payload jsonb)
--    - public.superadmin_update_cliente_details(p_user_id uuid, p_payload jsonb)
--    com espelhamento seguro em waitlist/profiles/associations e auditoria
--    completa (antes/depois) em public.admin_audit_logs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Limpeza definitiva de UTF-8 e deduplicação em public.coco_agenda_bairros
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.coco_agenda_bairros') IS NOT NULL THEN
    -- 1A. Corrige dias da semana corrompidos (U+FFFD / mojibake)
    UPDATE public.coco_agenda_bairros
    SET dia_semana = 'Terça-feira'
    WHERE dia_semana LIKE 'Ter' || chr(65533) || 'a-feira%'
       OR lower(trim(dia_semana)) IN ('terca-feira', 'terÃ§a-feira', 'ter?a-feira');

    UPDATE public.coco_agenda_bairros
    SET dia_semana = 'Sábado'
    WHERE dia_semana LIKE 'S' || chr(65533) || 'bado%'
       OR lower(trim(dia_semana)) IN ('sabado', 'sÃ¡bado', 's?bado');

    -- 1B. Corrige nomes de bairros corrompidos (U+FFFD / mojibake)
    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Itaguá'
    WHERE bairro_nome LIKE 'Itagu' || chr(65533) || '%'
       OR lower(trim(bairro_nome)) IN ('itagua', 'itaguÃ¡', 'itagu?');

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Perequê-Açu'
    WHERE bairro_nome LIKE 'Perequ' || chr(65533) || '-A' || chr(65533) || 'u%'
       OR bairro_nome LIKE 'Perequ' || chr(65533) || '%'
       OR lower(trim(bairro_nome)) IN ('pereque-acu', 'perequÃª-aÃ§u', 'perequ?-a?u');

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Perequê-Mirim'
    WHERE bairro_nome LIKE 'Perequ' || chr(65533) || '-Mirim%'
       OR lower(trim(bairro_nome)) IN ('pereque-mirim', 'perequÃª-mirim');

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Tenório'
    WHERE bairro_nome LIKE 'Ten' || chr(65533) || 'rio%'
       OR lower(trim(bairro_nome)) IN ('tenorio', 'tenÃ³rio', 'ten?rio');

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Praia do Félix'
    WHERE bairro_nome LIKE 'Praia do F' || chr(65533) || 'lix%';

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Praia do Lázaro'
    WHERE bairro_nome LIKE 'Praia do L' || chr(65533) || 'zaro%';

    UPDATE public.coco_agenda_bairros
    SET bairro_nome = 'Sapê'
    WHERE bairro_nome LIKE 'Sap' || chr(65533) || '%';

    -- 1C. Remove duplicatas exatas mantendo o registro mais antigo (e íntegro)
    DELETE FROM public.coco_agenda_bairros a
    USING (
      SELECT
        id,
        row_number() OVER (
          PARTITION BY lower(trim(dia_semana)), lower(trim(bairro_nome))
          ORDER BY created_at ASC NULLS LAST, id ASC
        ) AS rn
      FROM public.coco_agenda_bairros
    ) dup
    WHERE a.id = dup.id
      AND dup.rn > 1;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_coco_agenda_bairros_unique_dia_bairro
  ON public.coco_agenda_bairros (lower(trim(dia_semana)), lower(trim(bairro_nome)));

-- ----------------------------------------------------------------------------
-- 2. RPC Exclusiva de super_admin: public.superadmin_update_entidade_details
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.superadmin_update_entidade_details(
  p_user_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_caller_email text;
  v_caller_nome text;
  v_audit_profile_id uuid;
  v_old public.usuarios%ROWTYPE;
  v_new public.usuarios%ROWTYPE;
  v_meta jsonb;
  v_razao text;
  v_fantasia text;
  v_cnpj text;
  v_email text;
  v_telefone text;
  v_resp_nome text;
  v_resp_cpf text;
  v_resp_cargo text;
  v_resp_contato text;
  v_cidade text;
  v_bairro text;
  v_endereco text;
  v_email_conflict boolean := false;
BEGIN
  IF NOT public.is_strict_super_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin pode editar dados cadastrais de Entidades.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID da entidade é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_old
  FROM public.usuarios
  WHERE id = p_user_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entidade não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  v_meta := COALESCE(v_old.metadata, '{}'::jsonb);

  v_razao := CASE
    WHEN p_payload ? 'razao_social' THEN NULLIF(trim(COALESCE(p_payload->>'razao_social', '')), '')
    ELSE v_old.razao_social
  END;
  v_fantasia := CASE
    WHEN p_payload ? 'nome_fantasia' THEN NULLIF(trim(COALESCE(p_payload->>'nome_fantasia', '')), '')
    ELSE v_old.nome_fantasia
  END;
  v_cnpj := CASE
    WHEN p_payload ? 'cnpj' THEN NULLIF(regexp_replace(COALESCE(p_payload->>'cnpj', ''), '\D', '', 'g'), '')
    ELSE v_old.cnpj
  END;
  v_email := CASE
    WHEN p_payload ? 'email' THEN NULLIF(lower(trim(COALESCE(p_payload->>'email', ''))), '')
    ELSE v_old.email
  END;
  v_telefone := CASE
    WHEN p_payload ? 'telefone' THEN NULLIF(trim(COALESCE(p_payload->>'telefone', '')), '')
    ELSE v_old.telefone
  END;
  v_resp_nome := CASE
    WHEN p_payload ? 'responsavel_nome' THEN NULLIF(trim(COALESCE(p_payload->>'responsavel_nome', '')), '')
    ELSE v_old.responsavel_legal
  END;
  v_resp_cpf := CASE
    WHEN p_payload ? 'responsavel_cpf' THEN NULLIF(regexp_replace(COALESCE(p_payload->>'responsavel_cpf', ''), '\D', '', 'g'), '')
    ELSE v_old.cpf_responsavel
  END;
  v_resp_cargo := CASE
    WHEN p_payload ? 'responsavel_cargo' THEN NULLIF(trim(COALESCE(p_payload->>'responsavel_cargo', '')), '')
    ELSE v_meta->>'cargo_responsavel'
  END;
  v_resp_contato := CASE
    WHEN p_payload ? 'responsavel_contato' THEN NULLIF(trim(COALESCE(p_payload->>'responsavel_contato', '')), '')
    ELSE v_meta->>'telefone_responsavel'
  END;
  v_cidade := CASE
    WHEN p_payload ? 'cidade' THEN NULLIF(trim(COALESCE(p_payload->>'cidade', '')), '')
    ELSE v_meta->>'cidade'
  END;
  v_bairro := CASE
    WHEN p_payload ? 'bairro' THEN NULLIF(trim(COALESCE(p_payload->>'bairro', '')), '')
    ELSE COALESCE(v_old.bairro, v_old.bairro_moradia, v_old.bairro_residencia)
  END;
  v_endereco := CASE
    WHEN p_payload ? 'endereco' THEN NULLIF(trim(COALESCE(p_payload->>'endereco', '')), '')
    ELSE v_meta->>'endereco'
  END;

  -- Valida unicidade de e-mail se alterado
  IF v_email IS NOT NULL AND lower(COALESCE(v_old.email, '')) <> v_email THEN
    SELECT EXISTS (
      SELECT 1 FROM public.usuarios u
      WHERE lower(u.email) = v_email AND u.id <> p_user_id
    ) INTO v_email_conflict;

    IF v_email_conflict THEN
      RAISE EXCEPTION 'Este e-mail já está em uso por outra conta na plataforma.' USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_razao IS NOT NULL THEN
    v_meta := jsonb_set(v_meta, '{razao_social}', to_jsonb(v_razao), true);
  END IF;
  IF v_cnpj IS NOT NULL THEN
    v_meta := jsonb_set(v_meta, '{cnpj}', to_jsonb(v_cnpj), true);
  END IF;
  IF p_payload ? 'responsavel_cargo' THEN
    v_meta := jsonb_set(v_meta, '{cargo_responsavel}', to_jsonb(COALESCE(v_resp_cargo, '')), true);
  END IF;
  IF p_payload ? 'responsavel_contato' THEN
    v_meta := jsonb_set(v_meta, '{telefone_responsavel}', to_jsonb(COALESCE(v_resp_contato, '')), true);
  END IF;
  IF p_payload ? 'cidade' THEN
    v_meta := jsonb_set(v_meta, '{cidade}', to_jsonb(COALESCE(v_cidade, '')), true);
  END IF;
  IF p_payload ? 'endereco' THEN
    v_meta := jsonb_set(v_meta, '{endereco}', to_jsonb(COALESCE(v_endereco, '')), true);
  END IF;

  UPDATE public.usuarios
  SET
    razao_social = v_razao,
    nome_fantasia = v_fantasia,
    nome = COALESCE(v_fantasia, v_razao, nome),
    cnpj = v_cnpj,
    email = COALESCE(v_email, email),
    telefone = v_telefone,
    responsavel_legal = v_resp_nome,
    cpf_responsavel = v_resp_cpf,
    bairro = v_bairro,
    bairro_moradia = v_bairro,
    bairro_residencia = v_bairro,
    metadata = v_meta,
    updated_at = now()
  WHERE id = p_user_id
  RETURNING * INTO v_new;

  -- Espelhamento seguro em public.waitlist (quando houver linha correspondente)
  BEGIN
    UPDATE public.waitlist
    SET
      razao_social = COALESCE(v_razao, razao_social),
      nome_fantasia = COALESCE(v_fantasia, nome_fantasia),
      nome = COALESCE(v_fantasia, v_razao, nome),
      cnpj = COALESCE(v_cnpj, cnpj),
      email = COALESCE(v_email, email),
      telefone = COALESCE(v_telefone, telefone),
      responsavel_legal = COALESCE(v_resp_nome, responsavel_legal),
      cpf_responsavel = COALESCE(v_resp_cpf, cpf_responsavel),
      bairro_moradia = COALESCE(v_bairro, bairro_moradia)
    WHERE user_id = p_user_id
       OR (v_old.email IS NOT NULL AND lower(email) = lower(v_old.email));
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- Espelhamento seguro em public.associations (quando esta conta PJ for gestora oficial)
  BEGIN
    UPDATE public.associations
    SET
      nome = COALESCE(v_fantasia, v_razao, nome),
      name = COALESCE(v_fantasia, v_razao, name),
      cnpj = COALESCE(v_cnpj, cnpj),
      email_oficial = COALESCE(v_email, email_oficial),
      presidente_nome = COALESCE(v_resp_nome, presidente_nome),
      presidente_cpf = COALESCE(v_resp_cpf, presidente_cpf),
      telefone_responsavel = COALESCE(v_resp_contato, v_telefone, telefone_responsavel),
      endereco_sede = COALESCE(v_endereco, endereco_sede),
      updated_at = now()
    WHERE gestor_user_id = p_user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_anterior, valor_novo, resultado, criticidade
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Super Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    'superadmin_update_entidade',
    'Entidades',
    'admin_entidades',
    'usuarios',
    p_user_id::text,
    jsonb_build_object(
      'razao_social', v_old.razao_social,
      'nome_fantasia', v_old.nome_fantasia,
      'cnpj', v_old.cnpj,
      'email', v_old.email,
      'telefone', v_old.telefone,
      'responsavel_legal', v_old.responsavel_legal,
      'cpf_responsavel', v_old.cpf_responsavel,
      'bairro', v_old.bairro,
      'cidade', v_old.metadata->>'cidade',
      'endereco', v_old.metadata->>'endereco'
    ),
    jsonb_build_object(
      'razao_social', v_new.razao_social,
      'nome_fantasia', v_new.nome_fantasia,
      'cnpj', v_new.cnpj,
      'email', v_new.email,
      'telefone', v_new.telefone,
      'responsavel_legal', v_new.responsavel_legal,
      'cpf_responsavel', v_new.cpf_responsavel,
      'bairro', v_new.bairro,
      'cidade', v_new.metadata->>'cidade',
      'endereco', v_new.metadata->>'endereco'
    ),
    'sucesso',
    'ALTA'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'usuario', to_jsonb(v_new)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.superadmin_update_entidade_details(uuid, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. RPC Exclusiva de super_admin: public.superadmin_update_cliente_details
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.superadmin_update_cliente_details(
  p_user_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := COALESCE(public.resolve_my_canonical_usuario_id(), auth.uid());
  v_caller_email text;
  v_caller_nome text;
  v_audit_profile_id uuid;
  v_old public.usuarios%ROWTYPE;
  v_new public.usuarios%ROWTYPE;
  v_meta jsonb;
  v_nome text;
  v_email text;
  v_cpf text;
  v_data_nasc text;
  v_telefone text;
  v_cidade text;
  v_bairro_moradia text;
  v_bairro_trabalho text;
  v_endereco text;
  v_praias_text text;
  v_praias_arr text[];
  v_email_conflict boolean := false;
BEGIN
  IF NOT public.is_strict_super_admin() THEN
    RAISE EXCEPTION 'Permissão negada: apenas Super Admin pode editar dados cadastrais de Clientes.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID do cliente é obrigatório.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_old
  FROM public.usuarios
  WHERE id = p_user_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_meta := COALESCE(v_old.metadata, '{}'::jsonb);

  v_nome := CASE
    WHEN p_payload ? 'nome' THEN NULLIF(trim(COALESCE(p_payload->>'nome', '')), '')
    ELSE v_old.nome
  END;
  v_email := CASE
    WHEN p_payload ? 'email' THEN NULLIF(lower(trim(COALESCE(p_payload->>'email', ''))), '')
    ELSE v_old.email
  END;
  v_cpf := CASE
    WHEN p_payload ? 'cpf' THEN NULLIF(regexp_replace(COALESCE(p_payload->>'cpf', ''), '\D', '', 'g'), '')
    ELSE v_old.cpf
  END;
  v_data_nasc := CASE
    WHEN p_payload ? 'data_nascimento' THEN NULLIF(trim(COALESCE(p_payload->>'data_nascimento', '')), '')
    ELSE v_meta->>'data_nascimento'
  END;
  v_telefone := CASE
    WHEN p_payload ? 'telefone' THEN NULLIF(trim(COALESCE(p_payload->>'telefone', '')), '')
    ELSE v_old.telefone
  END;
  v_cidade := CASE
    WHEN p_payload ? 'cidade' THEN NULLIF(trim(COALESCE(p_payload->>'cidade', '')), '')
    ELSE v_meta->>'cidade'
  END;
  v_bairro_moradia := CASE
    WHEN p_payload ? 'bairro_moradia' THEN NULLIF(trim(COALESCE(p_payload->>'bairro_moradia', '')), '')
    ELSE COALESCE(v_old.bairro_moradia, v_old.bairro_residencia, v_old.bairro)
  END;
  v_bairro_trabalho := CASE
    WHEN p_payload ? 'bairro_trabalho' THEN NULLIF(trim(COALESCE(p_payload->>'bairro_trabalho', '')), '')
    ELSE v_old.bairro_trabalho
  END;
  v_endereco := CASE
    WHEN p_payload ? 'endereco' THEN NULLIF(trim(COALESCE(p_payload->>'endereco', '')), '')
    ELSE v_meta->>'endereco'
  END;
  v_praias_text := CASE
    WHEN p_payload ? 'praias_frequenta' THEN NULLIF(trim(COALESCE(p_payload->>'praias_frequenta', '')), '')
    ELSE v_old.praias_frequenta
  END;

  IF p_payload ? 'praias_frequenta' THEN
    IF v_praias_text IS NULL THEN
      v_praias_arr := '{}'::text[];
    ELSE
      SELECT ARRAY(
        SELECT trim(x) FROM unnest(string_to_array(v_praias_text, ',')) AS x WHERE trim(x) <> ''
      ) INTO v_praias_arr;
    END IF;
  ELSE
    v_praias_arr := v_old.praias;
  END IF;

  IF v_email IS NOT NULL AND lower(COALESCE(v_old.email, '')) <> v_email THEN
    SELECT EXISTS (
      SELECT 1 FROM public.usuarios u
      WHERE lower(u.email) = v_email AND u.id <> p_user_id
    ) INTO v_email_conflict;

    IF v_email_conflict THEN
      RAISE EXCEPTION 'Este e-mail já está em uso por outra conta na plataforma.' USING ERRCODE = '23505';
    END IF;
  END IF;

  IF p_payload ? 'data_nascimento' THEN
    v_meta := jsonb_set(v_meta, '{data_nascimento}', to_jsonb(COALESCE(v_data_nasc, '')), true);
  END IF;
  IF p_payload ? 'cidade' THEN
    v_meta := jsonb_set(v_meta, '{cidade}', to_jsonb(COALESCE(v_cidade, '')), true);
  END IF;
  IF p_payload ? 'endereco' THEN
    v_meta := jsonb_set(v_meta, '{endereco}', to_jsonb(COALESCE(v_endereco, '')), true);
  END IF;

  UPDATE public.usuarios
  SET
    nome = COALESCE(v_nome, nome),
    email = COALESCE(v_email, email),
    cpf = v_cpf,
    telefone = v_telefone,
    bairro = v_bairro_moradia,
    bairro_moradia = v_bairro_moradia,
    bairro_residencia = v_bairro_moradia,
    bairro_trabalho = v_bairro_trabalho,
    praias_frequenta = v_praias_text,
    praias = v_praias_arr,
    metadata = v_meta,
    updated_at = now()
  WHERE id = p_user_id
  RETURNING * INTO v_new;

  -- Espelhamento seguro em public.profiles
  BEGIN
    UPDATE public.profiles
    SET
      name = COALESCE(v_nome, name),
      email = COALESCE(v_email, email),
      phone = COALESCE(v_telefone, phone),
      cpf = COALESCE(v_cpf, cpf),
      bairro_moradia = COALESCE(v_bairro_moradia, bairro_moradia),
      bairro_trabalho = COALESCE(v_bairro_trabalho, bairro_trabalho),
      cidade = COALESCE(v_cidade, cidade),
      endereco = COALESCE(v_endereco, endereco),
      praias_frequenta = COALESCE(v_praias_text, praias_frequenta)
    WHERE id = p_user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- Espelhamento seguro em public.waitlist
  BEGIN
    UPDATE public.waitlist
    SET
      nome = COALESCE(v_nome, nome),
      email = COALESCE(v_email, email),
      cpf = COALESCE(v_cpf, cpf),
      telefone = COALESCE(v_telefone, telefone),
      bairro_moradia = COALESCE(v_bairro_moradia, bairro_moradia),
      bairro_trabalho = COALESCE(v_bairro_trabalho, bairro_trabalho)
    WHERE user_id = p_user_id
       OR (v_old.email IS NOT NULL AND lower(email) = lower(v_old.email));
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  SELECT u.email, u.nome INTO v_caller_email, v_caller_nome
  FROM public.usuarios u WHERE u.id = v_caller_uid LIMIT 1;
  SELECT p.id INTO v_audit_profile_id FROM public.profiles p WHERE p.id = v_caller_uid LIMIT 1;

  INSERT INTO public.admin_audit_logs (
    admin_id, admin_nome, admin_email, acao, categoria, modulo, entidade, registro_id,
    valor_anterior, valor_novo, resultado, criticidade
  )
  VALUES (
    v_audit_profile_id,
    COALESCE(v_caller_nome, v_caller_email, 'Super Admin'),
    COALESCE(v_caller_email, 'ubt.servicos@gmail.com'),
    'superadmin_update_cliente',
    'Usuarios',
    'admin_clientes',
    'usuarios',
    p_user_id::text,
    jsonb_build_object(
      'nome', v_old.nome,
      'email', v_old.email,
      'cpf', v_old.cpf,
      'telefone', v_old.telefone,
      'bairro_moradia', v_old.bairro_moradia,
      'bairro_trabalho', v_old.bairro_trabalho,
      'cidade', v_old.metadata->>'cidade',
      'endereco', v_old.metadata->>'endereco',
      'praias_frequenta', v_old.praias_frequenta
    ),
    jsonb_build_object(
      'nome', v_new.nome,
      'email', v_new.email,
      'cpf', v_new.cpf,
      'telefone', v_new.telefone,
      'bairro_moradia', v_new.bairro_moradia,
      'bairro_trabalho', v_new.bairro_trabalho,
      'cidade', v_new.metadata->>'cidade',
      'endereco', v_new.metadata->>'endereco',
      'praias_frequenta', v_new.praias_frequenta
    ),
    'sucesso',
    'ALTA'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'usuario', to_jsonb(v_new)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.superadmin_update_cliente_details(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
