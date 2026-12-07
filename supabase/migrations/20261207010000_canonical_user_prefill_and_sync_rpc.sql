-- ============================================================================
-- Migration: 20261207010000_canonical_user_prefill_and_sync_rpc.sql
-- Release:   v1.34.2-fix-admin-nav-fundador-redirect-and-global-prefill-persistence
-- Objetivo:
--   1. Garantir colunas canônicas de e-mail e endereço em public.profiles;
--   2. Backfill idempotente via COALESCE a partir de auth.users, usuarios,
--      waitlist, estabelecimentos e todas as tabelas de prestadores;
--   3. Criar RPCs SECURITY DEFINER (estritamente auth.uid()):
--      - public.get_my_canonical_prefill_data()
--      - public.sync_my_canonical_profile_data(p_data jsonb)
-- ============================================================================

-- 1. Colunas canônicas adicionais em public.profiles (idempotente)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS cep text,
  ADD COLUMN IF NOT EXISTS rua text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS complemento text,
  ADD COLUMN IF NOT EXISTS bairro text,
  ADD COLUMN IF NOT EXISTS cidade text,
  ADD COLUMN IF NOT EXISTS estado text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

-- 2. Helper interno para normalização de gênero/sexo canônico
CREATE OR REPLACE FUNCTION public._normalize_canonical_gender(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text := lower(trim(coalesce(p_raw, '')));
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;
  IF v_clean IN ('f', 'fem', 'feminino', 'mulher', 'female') THEN
    RETURN 'feminino';
  END IF;
  IF v_clean IN ('m', 'masc', 'masculino', 'homem', 'male') THEN
    RETURN 'masculino';
  END IF;
  IF v_clean IN ('outro', 'other', 'nao_binario', 'não-binário') THEN
    RETURN 'outro';
  END IF;
  IF v_clean IN ('nao_informado', 'não informado', 'prefiro_nao_informar', 'prefiro não informar') THEN
    RETURN 'nao_informado';
  END IF;
  RETURN NULL;
END;
$$;

-- 3. Backfill idempotente em public.profiles via COALESCE (nunca sobrescreve preenchido por NULL)
WITH latest_waitlist AS (
  SELECT DISTINCT ON (COALESCE(w.user_id::text, lower(trim(w.email))))
    w.user_id,
    lower(trim(w.email)) AS wl_email,
    nullif(trim(w.nome), '') AS wl_nome,
    nullif(regexp_replace(coalesce(w.cpf, ''), '\D', '', 'g'), '') AS wl_cpf,
    nullif(trim(w.telefone), '') AS wl_telefone,
    nullif(trim(w.cep_moradia), '') AS wl_cep,
    COALESCE(nullif(trim(w.bairro_moradia), ''), nullif(trim(w.bairro_residencia), ''), nullif(trim(w.bairro), '')) AS wl_bairro,
    nullif(trim(w.cidade), '') AS wl_cidade
  FROM public.waitlist w
  WHERE w.user_id IS NOT NULL OR nullif(trim(w.email), '') IS NOT NULL
  ORDER BY COALESCE(w.user_id::text, lower(trim(w.email))), w.updated_at DESC NULLS LAST, w.created_at DESC NULLS LAST
),
estab_by_user AS (
  SELECT DISTINCT ON (target_uid)
    target_uid,
    nullif(trim(e.cep), '') AS cep,
    nullif(trim(e.rua), '') AS rua,
    nullif(trim(e.numero), '') AS numero,
    nullif(trim(e.complemento), '') AS complemento,
    nullif(trim(e.bairro), '') AS bairro,
    nullif(trim(e.cidade), '') AS cidade,
    nullif(trim(e.estado), '') AS estado,
    e.latitude,
    e.longitude,
    nullif(trim(e.responsavel_legal_nome), '') AS resp_nome,
    nullif(regexp_replace(coalesce(e.responsavel_legal_cpf, ''), '\D', '', 'g'), '') AS resp_cpf,
    nullif(trim(e.responsavel_legal_telefone), '') AS resp_tel
  FROM (
    SELECT e.*, e.owner_user_id AS target_uid
    FROM public.estabelecimentos e
    WHERE e.owner_user_id IS NOT NULL
    UNION ALL
    SELECT e.*, em.user_id AS target_uid
    FROM public.estabelecimentos e
    JOIN public.estabelecimento_memberships em
      ON em.estabelecimento_id = e.id
     AND em.ativo = true
     AND em.role = 'gestao'
  ) e
  ORDER BY target_uid, e.updated_at DESC NULLS LAST, e.created_at DESC NULLS LAST
)
UPDATE public.profiles p
SET
  name = COALESCE(
    nullif(trim(p.name), ''),
    nullif(trim(u.nome), ''),
    nullif(trim(au.raw_user_meta_data->>'nome'), ''),
    nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
    wl.wl_nome,
    nullif(trim(dp.nome), ''),
    est.resp_nome
  ),
  email = COALESCE(
    nullif(trim(p.email), ''),
    nullif(trim(au.email), ''),
    nullif(trim(u.email), ''),
    wl.wl_email
  ),
  cpf = COALESCE(
    nullif(regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(u.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(pm.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(pc.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(pa.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(dp.cpf, ''), '\D', '', 'g'), ''),
    wl.wl_cpf,
    est.resp_cpf
  ),
  phone = COALESCE(
    nullif(trim(p.phone), ''),
    nullif(trim(u.telefone), ''),
    nullif(trim(au.raw_user_meta_data->>'telefone'), ''),
    wl.wl_telefone,
    nullif(trim(pa.telefone), ''),
    nullif(trim(dp.telefone), ''),
    est.resp_tel
  ),
  genero = COALESCE(
    public._normalize_canonical_gender(p.genero),
    public._normalize_canonical_gender(au.raw_user_meta_data->>'genero'),
    public._normalize_canonical_gender(pm.gender),
    public._normalize_canonical_gender(pc.gender),
    public._normalize_canonical_gender(dp.gender),
    public._normalize_canonical_gender(dp.sexo)
  ),
  cep = COALESCE(
    nullif(trim(p.cep), ''),
    nullif(trim(pad.cep), ''),
    nullif(trim(ppz.cep), ''),
    est.cep,
    wl.wl_cep,
    nullif(trim(dp.endereco->>'cep'), '')
  ),
  rua = COALESCE(
    nullif(trim(p.rua), ''),
    nullif(trim(pad.rua), ''),
    nullif(trim(ppz.rua), ''),
    est.rua,
    nullif(trim(dp.endereco->>'rua'), ''),
    nullif(trim(dp.endereco->>'logradouro'), '')
  ),
  numero = COALESCE(
    nullif(trim(p.numero), ''),
    nullif(trim(pad.numero), ''),
    nullif(trim(ppz.numero), ''),
    est.numero,
    nullif(trim(dp.endereco->>'numero'), '')
  ),
  complemento = COALESCE(
    nullif(trim(p.complemento), ''),
    est.complemento,
    nullif(trim(dp.endereco->>'complemento'), '')
  ),
  bairro = COALESCE(
    nullif(trim(p.bairro), ''),
    nullif(trim(p.bairro_moradia), ''),
    nullif(trim(pad.bairro), ''),
    nullif(trim(ppz.bairro), ''),
    est.bairro,
    nullif(trim(u.bairro_moradia), ''),
    nullif(trim(u.bairro_residencia), ''),
    nullif(trim(u.bairro), ''),
    wl.wl_bairro,
    nullif(trim(dp.endereco->>'bairro'), '')
  ),
  cidade = COALESCE(
    nullif(trim(p.cidade), ''),
    nullif(trim(pad.cidade), ''),
    nullif(trim(ppz.cidade), ''),
    est.cidade,
    nullif(trim(ac.cidade), ''),
    nullif(trim(pb.cidade), ''),
    nullif(trim(pcr.cidade), ''),
    nullif(trim(peb.cidade), ''),
    nullif(trim(ppet.cidade), ''),
    wl.wl_cidade,
    nullif(trim(dp.endereco->>'cidade'), '')
  ),
  estado = COALESCE(
    nullif(trim(p.estado), ''),
    nullif(trim(pad.estado), ''),
    nullif(trim(ppz.estado), ''),
    est.estado,
    nullif(trim(dp.endereco->>'estado'), ''),
    nullif(trim(dp.endereco->>'uf'), '')
  ),
  latitude = COALESCE(p.latitude, pad.latitude, ppz.latitude, est.latitude, dp.lat),
  longitude = COALESCE(p.longitude, pad.longitude, ppz.longitude, est.longitude, dp.lng),
  doc_tipo = COALESCE(
    nullif(trim(p.doc_tipo), ''),
    CASE WHEN COALESCE(nullif(trim(p.cnh_frente_url), ''), nullif(trim(pm.cnh_frente_url), ''), nullif(trim(pc.cnh_frente_url), '')) IS NOT NULL THEN 'cnh' END,
    nullif(trim(pad.doc_tipo), ''),
    nullif(trim(ppz.doc_tipo), ''),
    nullif(trim(pa.doc_tipo), ''),
    nullif(trim(dp.doc_tipo), ''),
    nullif(trim(ac.doc_tipo), ''),
    nullif(trim(pb.doc_tipo), ''),
    nullif(trim(pcr.doc_tipo), ''),
    nullif(trim(peb.doc_tipo), ''),
    nullif(trim(ppet.doc_tipo), '')
  ),
  cnh_frente_url = COALESCE(nullif(trim(p.cnh_frente_url), ''), nullif(trim(pm.cnh_frente_url), ''), nullif(trim(pc.cnh_frente_url), '')),
  cnh_verso_url  = COALESCE(nullif(trim(p.cnh_verso_url), ''),  nullif(trim(pm.cnh_verso_url), ''),  nullif(trim(pc.cnh_verso_url), '')),
  cnh_selfie_url = COALESCE(nullif(trim(p.cnh_selfie_url), ''), nullif(trim(pm.selfie_cnh_url), ''), nullif(trim(pm.selfie_url), ''), nullif(trim(pc.selfie_cnh_url), ''), nullif(trim(pc.selfie_url), '')),
  doc_frente_url = COALESCE(
    nullif(trim(p.doc_frente_url), ''),
    nullif(trim(p.cnh_frente_url), ''),
    nullif(trim(pm.cnh_frente_url), ''),
    nullif(trim(pc.cnh_frente_url), ''),
    nullif(trim(pad.doc_frente_url), ''),
    nullif(trim(ppz.doc_frente_url), ''),
    nullif(trim(pa.doc_frente_url), ''),
    nullif(trim(pa.rg_cnh_frente_url), ''),
    nullif(trim(dp.doc_frente_url), ''),
    nullif(trim(dp.rg_cnh_frente_url), ''),
    nullif(trim(ac.doc_frente_url), ''),
    nullif(trim(pb.doc_frente_url), ''),
    nullif(trim(pcr.doc_frente_url), ''),
    nullif(trim(peb.doc_frente_url), ''),
    nullif(trim(ppet.doc_frente_url), '')
  ),
  doc_verso_url = COALESCE(
    nullif(trim(p.doc_verso_url), ''),
    nullif(trim(p.cnh_verso_url), ''),
    nullif(trim(pm.cnh_verso_url), ''),
    nullif(trim(pc.cnh_verso_url), ''),
    nullif(trim(pad.doc_verso_url), ''),
    nullif(trim(ppz.doc_verso_url), ''),
    nullif(trim(pa.doc_verso_url), ''),
    nullif(trim(pa.rg_cnh_verso_url), ''),
    nullif(trim(dp.doc_verso_url), ''),
    nullif(trim(dp.rg_cnh_verso_url), ''),
    nullif(trim(ac.doc_verso_url), ''),
    nullif(trim(pb.doc_verso_url), ''),
    nullif(trim(pcr.doc_verso_url), ''),
    nullif(trim(peb.doc_verso_url), ''),
    nullif(trim(ppet.doc_verso_url), '')
  ),
  selfie_doc_url = COALESCE(
    nullif(trim(p.selfie_doc_url), ''),
    nullif(trim(p.cnh_selfie_url), ''),
    nullif(trim(pm.selfie_cnh_url), ''),
    nullif(trim(pm.selfie_url), ''),
    nullif(trim(pc.selfie_cnh_url), ''),
    nullif(trim(pc.selfie_url), ''),
    nullif(trim(pad.selfie_doc_url), ''),
    nullif(trim(ppz.selfie_doc_url), ''),
    nullif(trim(pa.selfie_doc_url), ''),
    nullif(trim(pa.selfie_url), ''),
    nullif(trim(dp.selfie_doc_url), ''),
    nullif(trim(dp.selfie_url), ''),
    nullif(trim(ac.selfie_doc_url), ''),
    nullif(trim(pb.selfie_doc_url), ''),
    nullif(trim(pcr.selfie_doc_url), ''),
    nullif(trim(peb.selfie_doc_url), ''),
    nullif(trim(ppet.selfie_doc_url), '')
  ),
  updated_at = now()
FROM auth.users au
LEFT JOIN public.usuarios u ON u.id = au.id
LEFT JOIN latest_waitlist wl ON wl.user_id = au.id OR (wl.user_id IS NULL AND wl.wl_email = lower(trim(au.email)))
LEFT JOIN public.prestador_mototaxi pm ON pm.user_id = au.id
LEFT JOIN public.prestador_carro pc ON pc.user_id = au.id
LEFT JOIN public.prestador_ambulante pa ON pa.user_id = au.id
LEFT JOIN public.diarista_perfis dp ON dp.user_id = au.id
LEFT JOIN public.prestador_adega pad ON pad.user_id = au.id
LEFT JOIN public.prestador_pizza ppz ON ppz.user_id = au.id
LEFT JOIN public.arte_cultura_organizacoes ac ON ac.user_id = au.id
LEFT JOIN public.prestador_beleza pb ON pb.user_id = au.id
LEFT JOIN public.prestador_casa_reparos pcr ON pcr.user_id = au.id
LEFT JOIN public.prestador_esportes_bem_estar peb ON peb.user_id = au.id
LEFT JOIN public.prestador_pet ppet ON ppet.user_id = au.id
LEFT JOIN estab_by_user est ON est.target_uid = au.id
WHERE p.id = au.id;

-- 4. RPC: public.get_my_canonical_prefill_data() — estritamente isolada em auth.uid()
CREATE OR REPLACE FUNCTION public.get_my_canonical_prefill_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_auth record;
  v_prof record;
  v_usr record;
  v_wl record;
  v_moto record;
  v_carro record;
  v_amb record;
  v_diar record;
  v_adega record;
  v_pizza record;
  v_arte record;
  v_beleza record;
  v_casa record;
  v_esp record;
  v_pet record;
  v_estab record;
  v_sources text[] := ARRAY[]::text[];

  v_nome text;
  v_cpf text;
  v_dob text;
  v_email text;
  v_tel text;
  v_sexo text;
  v_pix text;
  v_pix_tipo text;

  v_cnh_frente text;
  v_cnh_verso text;
  v_cnh_selfie text;
  v_doc_frente text;
  v_doc_verso text;
  v_selfie_doc text;
  v_doc_tipo text;
  v_cnh_num text;
  v_ear_cnh boolean;

  v_cep text;
  v_rua text;
  v_numero text;
  v_complemento text;
  v_bairro text;
  v_cidade text;
  v_estado text;
  v_lat double precision;
  v_lng double precision;

  v_nome_fantasia text;
  v_razao_social text;
  v_cnpj text;
  v_cnpj_doc_url text;
  v_ie text;
  v_ie_doc_url text;
  v_alvara_url text;
  v_bairros_atendidos text[];
  v_horario text;
  v_gender_locked boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'user_id', NULL,
      'gender_locked_by_kyc', false,
      'personal', '{}'::jsonb,
      'documents', '{}'::jsonb,
      'address', '{}'::jsonb,
      'business', '{}'::jsonb,
      'sources_found', '[]'::jsonb
    );
  END IF;

  SELECT id, email, raw_user_meta_data INTO v_auth FROM auth.users WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'auth.users'); END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'profiles'); END IF;

  SELECT * INTO v_usr FROM public.usuarios WHERE id = v_uid;
  IF FOUND THEN v_sources := array_append(v_sources, 'usuarios'); END IF;

  SELECT * INTO v_wl
  FROM public.waitlist w
  WHERE w.user_id = v_uid
     OR (v_auth.email IS NOT NULL AND lower(trim(w.email)) = lower(trim(v_auth.email)))
  ORDER BY (w.user_id = v_uid) DESC NULLS LAST, w.updated_at DESC NULLS LAST, w.created_at DESC NULLS LAST
  LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'waitlist'); END IF;

  SELECT * INTO v_moto FROM public.prestador_mototaxi WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_mototaxi'); END IF;

  SELECT * INTO v_carro FROM public.prestador_carro WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_carro'); END IF;

  SELECT * INTO v_amb FROM public.prestador_ambulante WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_ambulante'); END IF;

  SELECT * INTO v_diar FROM public.diarista_perfis WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'diarista_perfis'); END IF;

  SELECT * INTO v_adega FROM public.prestador_adega WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_adega'); END IF;

  SELECT * INTO v_pizza FROM public.prestador_pizza WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_pizza'); END IF;

  SELECT * INTO v_arte FROM public.arte_cultura_organizacoes WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'arte_cultura_organizacoes'); END IF;

  SELECT * INTO v_beleza FROM public.prestador_beleza WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_beleza'); END IF;

  SELECT * INTO v_casa FROM public.prestador_casa_reparos WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_casa_reparos'); END IF;

  SELECT * INTO v_esp FROM public.prestador_esportes_bem_estar WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_esportes_bem_estar'); END IF;

  SELECT * INTO v_pet FROM public.prestador_pet WHERE user_id = v_uid LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'prestador_pet'); END IF;

  SELECT e.* INTO v_estab
  FROM public.estabelecimentos e
  WHERE e.owner_user_id = v_uid
     OR EXISTS (
       SELECT 1
       FROM public.estabelecimento_memberships em
       WHERE em.estabelecimento_id = e.id
         AND em.user_id = v_uid
         AND em.ativo = true
         AND em.role = 'gestao'
     )
  ORDER BY (e.owner_user_id = v_uid) DESC, e.updated_at DESC NULLS LAST, e.created_at DESC NULLS LAST
  LIMIT 1;
  IF FOUND THEN v_sources := array_append(v_sources, 'estabelecimentos'); END IF;

  v_gender_locked :=
    coalesce(v_moto.kyc_status, '') = 'approved'
    OR coalesce(v_carro.kyc_status, '') = 'approved';

  -- PERSONAL
  v_nome := COALESCE(
    nullif(trim(v_prof.name), ''),
    nullif(trim(v_usr.nome), ''),
    nullif(trim(v_auth.raw_user_meta_data->>'nome'), ''),
    nullif(trim(v_auth.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(v_wl.nome), ''),
    nullif(trim(v_diar.nome), ''),
    nullif(trim(v_estab.responsavel_legal_nome), '')
  );

  v_cpf := COALESCE(
    nullif(regexp_replace(coalesce(v_prof.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_usr.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_moto.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_carro.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_amb.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_diar.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_wl.cpf, ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_auth.raw_user_meta_data->>'cpf', ''), '\D', '', 'g'), ''),
    nullif(regexp_replace(coalesce(v_estab.responsavel_legal_cpf, ''), '\D', '', 'g'), '')
  );

  v_dob := CASE
    WHEN v_prof.data_nascimento IS NOT NULL THEN to_char(v_prof.data_nascimento, 'YYYY-MM-DD')
    WHEN nullif(trim(v_auth.raw_user_meta_data->>'data_nascimento'), '') ~ '^\d{4}-\d{2}-\d{2}'
      THEN left(trim(v_auth.raw_user_meta_data->>'data_nascimento'), 10)
    ELSE NULL
  END;

  v_email := COALESCE(
    nullif(trim(v_prof.email), ''),
    nullif(trim(v_auth.email), ''),
    nullif(trim(v_usr.email), ''),
    nullif(trim(v_wl.email), ''),
    nullif(trim(v_estab.responsavel_legal_email), '')
  );

  v_tel := COALESCE(
    nullif(trim(v_prof.phone), ''),
    nullif(trim(v_usr.telefone), ''),
    nullif(trim(v_wl.telefone), ''),
    nullif(trim(v_auth.raw_user_meta_data->>'telefone'), ''),
    nullif(trim(v_amb.telefone), ''),
    nullif(trim(v_diar.telefone), ''),
    nullif(trim(v_estab.responsavel_legal_telefone), ''),
    nullif(trim(v_estab.whatsapp), ''),
    nullif(trim(v_estab.telefone), '')
  );

  v_sexo := COALESCE(
    public._normalize_canonical_gender(v_prof.genero),
    public._normalize_canonical_gender(v_moto.gender),
    public._normalize_canonical_gender(v_carro.gender),
    public._normalize_canonical_gender(v_diar.gender),
    public._normalize_canonical_gender(v_diar.sexo),
    public._normalize_canonical_gender(v_auth.raw_user_meta_data->>'genero')
  );

  v_pix := COALESCE(
    nullif(trim(v_usr.chave_pix), ''),
    nullif(trim(v_prof.pix_key), ''),
    nullif(trim(v_arte.chave_pix_doacao), ''),
    nullif(trim(v_wl.chave_pix), ''),
    nullif(trim(v_amb.chave_pix), ''),
    nullif(trim(v_diar.chave_pix), '')
  );

  v_pix_tipo := COALESCE(
    nullif(trim(v_usr.tipo_chave_pix), ''),
    nullif(trim(v_wl.tipo_chave_pix), '')
  );

  -- DOCUMENTS
  v_cnh_frente := COALESCE(
    nullif(trim(v_prof.cnh_frente_url), ''),
    nullif(trim(v_moto.cnh_frente_url), ''),
    nullif(trim(v_carro.cnh_frente_url), '')
  );
  v_cnh_verso := COALESCE(
    nullif(trim(v_prof.cnh_verso_url), ''),
    nullif(trim(v_moto.cnh_verso_url), ''),
    nullif(trim(v_carro.cnh_verso_url), '')
  );
  v_cnh_selfie := COALESCE(
    nullif(trim(v_prof.cnh_selfie_url), ''),
    nullif(trim(v_moto.selfie_cnh_url), ''),
    nullif(trim(v_moto.selfie_url), ''),
    nullif(trim(v_carro.selfie_cnh_url), ''),
    nullif(trim(v_carro.selfie_url), '')
  );

  v_doc_frente := COALESCE(
    nullif(trim(v_prof.doc_frente_url), ''),
    v_cnh_frente,
    nullif(trim(v_adega.doc_frente_url), ''),
    nullif(trim(v_pizza.doc_frente_url), ''),
    nullif(trim(v_amb.doc_frente_url), ''),
    nullif(trim(v_amb.rg_cnh_frente_url), ''),
    nullif(trim(v_diar.doc_frente_url), ''),
    nullif(trim(v_diar.rg_cnh_frente_url), ''),
    nullif(trim(v_arte.doc_frente_url), ''),
    nullif(trim(v_beleza.doc_frente_url), ''),
    nullif(trim(v_casa.doc_frente_url), ''),
    nullif(trim(v_esp.doc_frente_url), ''),
    nullif(trim(v_pet.doc_frente_url), '')
  );

  v_doc_verso := COALESCE(
    nullif(trim(v_prof.doc_verso_url), ''),
    v_cnh_verso,
    nullif(trim(v_adega.doc_verso_url), ''),
    nullif(trim(v_pizza.doc_verso_url), ''),
    nullif(trim(v_amb.doc_verso_url), ''),
    nullif(trim(v_amb.rg_cnh_verso_url), ''),
    nullif(trim(v_diar.doc_verso_url), ''),
    nullif(trim(v_diar.rg_cnh_verso_url), ''),
    nullif(trim(v_arte.doc_verso_url), ''),
    nullif(trim(v_beleza.doc_verso_url), ''),
    nullif(trim(v_casa.doc_verso_url), ''),
    nullif(trim(v_esp.doc_verso_url), ''),
    nullif(trim(v_pet.doc_verso_url), '')
  );

  v_selfie_doc := COALESCE(
    nullif(trim(v_prof.selfie_doc_url), ''),
    v_cnh_selfie,
    nullif(trim(v_adega.selfie_doc_url), ''),
    nullif(trim(v_pizza.selfie_doc_url), ''),
    nullif(trim(v_amb.selfie_doc_url), ''),
    nullif(trim(v_amb.selfie_url), ''),
    nullif(trim(v_diar.selfie_doc_url), ''),
    nullif(trim(v_diar.selfie_url), ''),
    nullif(trim(v_arte.selfie_doc_url), ''),
    nullif(trim(v_beleza.selfie_doc_url), ''),
    nullif(trim(v_casa.selfie_doc_url), ''),
    nullif(trim(v_esp.selfie_doc_url), ''),
    nullif(trim(v_pet.selfie_doc_url), '')
  );

  v_doc_tipo := COALESCE(
    nullif(trim(v_prof.doc_tipo), ''),
    CASE WHEN v_cnh_frente IS NOT NULL THEN 'cnh' END,
    nullif(trim(v_adega.doc_tipo), ''),
    nullif(trim(v_pizza.doc_tipo), ''),
    nullif(trim(v_amb.doc_tipo), ''),
    nullif(trim(v_diar.doc_tipo), ''),
    nullif(trim(v_arte.doc_tipo), ''),
    nullif(trim(v_beleza.doc_tipo), ''),
    nullif(trim(v_casa.doc_tipo), ''),
    nullif(trim(v_esp.doc_tipo), ''),
    nullif(trim(v_pet.doc_tipo), '')
  );

  v_cnh_num := COALESCE(nullif(trim(v_moto.cnh), ''), nullif(trim(v_carro.cnh), ''));
  v_ear_cnh := COALESCE(v_moto.ear_cnh, v_carro.ear_cnh, v_carro.possui_ear, false);

  -- ADDRESS
  v_cep := COALESCE(
    nullif(trim(v_prof.cep), ''),
    nullif(trim(v_adega.cep), ''),
    nullif(trim(v_pizza.cep), ''),
    nullif(trim(v_estab.cep), ''),
    nullif(trim(v_wl.cep_moradia), ''),
    nullif(trim(v_diar.endereco->>'cep'), '')
  );
  v_rua := COALESCE(
    nullif(trim(v_prof.rua), ''),
    nullif(trim(v_adega.rua), ''),
    nullif(trim(v_pizza.rua), ''),
    nullif(trim(v_estab.rua), ''),
    nullif(trim(v_diar.endereco->>'rua'), ''),
    nullif(trim(v_diar.endereco->>'logradouro'), '')
  );
  v_numero := COALESCE(
    nullif(trim(v_prof.numero), ''),
    nullif(trim(v_adega.numero), ''),
    nullif(trim(v_pizza.numero), ''),
    nullif(trim(v_estab.numero), ''),
    nullif(trim(v_diar.endereco->>'numero'), '')
  );
  v_complemento := COALESCE(
    nullif(trim(v_prof.complemento), ''),
    nullif(trim(v_estab.complemento), ''),
    nullif(trim(v_diar.endereco->>'complemento'), '')
  );
  v_bairro := COALESCE(
    nullif(trim(v_prof.bairro), ''),
    nullif(trim(v_prof.bairro_moradia), ''),
    nullif(trim(v_adega.bairro), ''),
    nullif(trim(v_pizza.bairro), ''),
    nullif(trim(v_estab.bairro), ''),
    nullif(trim(v_usr.bairro_moradia), ''),
    nullif(trim(v_usr.bairro_residencia), ''),
    nullif(trim(v_usr.bairro), ''),
    nullif(trim(v_wl.bairro_moradia), ''),
    nullif(trim(v_wl.bairro_residencia), ''),
    nullif(trim(v_wl.bairro), ''),
    nullif(trim(v_diar.endereco->>'bairro'), '')
  );
  v_cidade := COALESCE(
    nullif(trim(v_prof.cidade), ''),
    nullif(trim(v_adega.cidade), ''),
    nullif(trim(v_pizza.cidade), ''),
    nullif(trim(v_estab.cidade), ''),
    nullif(trim(v_arte.cidade), ''),
    nullif(trim(v_wl.cidade), ''),
    nullif(trim(v_diar.endereco->>'cidade'), '')
  );
  v_estado := COALESCE(
    nullif(trim(v_prof.estado), ''),
    nullif(trim(v_adega.estado), ''),
    nullif(trim(v_pizza.estado), ''),
    nullif(trim(v_estab.estado), ''),
    nullif(trim(v_diar.endereco->>'estado'), ''),
    nullif(trim(v_diar.endereco->>'uf'), '')
  );
  v_lat := COALESCE(v_prof.latitude, v_adega.latitude, v_pizza.latitude, v_estab.latitude, v_diar.lat);
  v_lng := COALESCE(v_prof.longitude, v_adega.longitude, v_pizza.longitude, v_estab.longitude, v_diar.lng);

  -- BUSINESS (PJ / Estabelecimento / Adegas / Pizzas / Arte & Cultura)
  v_nome_fantasia := COALESCE(
    nullif(trim(v_estab.nome_fantasia), ''),
    nullif(trim(v_adega.nome_fantasia), ''),
    nullif(trim(v_pizza.nome_fantasia), ''),
    nullif(trim(v_arte.nome_evento_ou_entidade), ''),
    nullif(trim(v_usr.nome_fantasia), ''),
    nullif(trim(v_wl.nome_fantasia), '')
  );
  v_razao_social := COALESCE(
    nullif(trim(v_estab.razao_social), ''),
    nullif(trim(v_arte.razao_social), ''),
    nullif(trim(v_usr.razao_social), ''),
    nullif(trim(v_wl.razao_social), '')
  );
  v_cnpj := COALESCE(
    nullif(trim(v_estab.cnpj), ''),
    nullif(trim(v_adega.cnpj), ''),
    nullif(trim(v_pizza.cnpj), ''),
    nullif(trim(v_arte.cnpj_responsavel), ''),
    nullif(trim(v_usr.cnpj), ''),
    nullif(trim(v_wl.cnpj), '')
  );
  v_cnpj_doc_url := COALESCE(
    nullif(trim(v_adega.cnpj_doc_url), ''),
    nullif(trim(v_pizza.cnpj_doc_url), ''),
    nullif(trim(v_arte.cnpj_doc_url), '')
  );
  v_ie := COALESCE(
    nullif(trim(v_estab.inscricao_estadual), ''),
    nullif(trim(v_adega.inscricao_estadual), ''),
    nullif(trim(v_pizza.inscricao_estadual), '')
  );
  v_ie_doc_url := COALESCE(
    nullif(trim(v_adega.inscricao_estadual_doc_url), ''),
    nullif(trim(v_pizza.inscricao_estadual_doc_url), '')
  );
  v_alvara_url := COALESCE(
    nullif(trim(v_adega.alvara_funcionamento_url), ''),
    nullif(trim(v_pizza.alvara_funcionamento_url), ''),
    nullif(trim(v_amb.alvara_photo_url), '')
  );
  v_bairros_atendidos := COALESCE(
    CASE WHEN array_length(v_adega.bairros_atendidos, 1) > 0 THEN v_adega.bairros_atendidos END,
    CASE WHEN array_length(v_pizza.bairros_atendidos, 1) > 0 THEN v_pizza.bairros_atendidos END,
    CASE WHEN array_length(v_estab.bairros_atendidos, 1) > 0 THEN v_estab.bairros_atendidos END,
    ARRAY[]::text[]
  );
  v_horario := COALESCE(
    nullif(trim(v_adega.horario_funcionamento), ''),
    nullif(trim(v_pizza.horario_funcionamento), ''),
    nullif(trim(v_estab.horario_funcionamento), '')
  );

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', v_uid,
    'gender_locked_by_kyc', v_gender_locked,
    'personal', jsonb_build_object(
      'nome_completo', v_nome,
      'cpf', v_cpf,
      'data_nascimento', v_dob,
      'email', v_email,
      'telefone', v_tel,
      'sexo', v_sexo,
      'chave_pix', v_pix,
      'tipo_chave_pix', v_pix_tipo
    ),
    'documents', jsonb_build_object(
      'doc_tipo', v_doc_tipo,
      'doc_frente_url', v_doc_frente,
      'doc_verso_url', v_doc_verso,
      'selfie_doc_url', v_selfie_doc,
      'cnh_frente_url', v_cnh_frente,
      'cnh_verso_url', v_cnh_verso,
      'cnh_selfie_url', v_cnh_selfie,
      'cnh_numero', v_cnh_num,
      'ear_cnh', v_ear_cnh
    ),
    'address', jsonb_build_object(
      'cep', v_cep,
      'rua', v_rua,
      'numero', v_numero,
      'complemento', v_complemento,
      'bairro', v_bairro,
      'cidade', v_cidade,
      'estado', v_estado,
      'latitude', v_lat,
      'longitude', v_lng
    ),
    'business', jsonb_build_object(
      'nome_fantasia', v_nome_fantasia,
      'razao_social', v_razao_social,
      'cnpj', v_cnpj,
      'cnpj_doc_url', v_cnpj_doc_url,
      'inscricao_estadual', v_ie,
      'inscricao_estadual_doc_url', v_ie_doc_url,
      'alvara_funcionamento_url', v_alvara_url,
      'bairros_atendidos', to_jsonb(coalesce(v_bairros_atendidos, ARRAY[]::text[])),
      'horario_funcionamento', v_horario,
      'titular_pix_doacao', nullif(trim(v_arte.titular_pix_doacao), ''),
      'chave_pix_doacao', nullif(trim(v_arte.chave_pix_doacao), '')
    ),
    'sources_found', to_jsonb(v_sources)
  );
END;
$$;

-- 5. RPC: public.sync_my_canonical_profile_data(p_data jsonb) — estritamente auth.uid()
CREATE OR REPLACE FUNCTION public.sync_my_canonical_profile_data(p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payload jsonb := coalesce(p_data, '{}'::jsonb);
  v_gender_locked boolean := false;

  v_nome text;
  v_cpf text;
  v_dob date;
  v_dob_raw text;
  v_email text;
  v_tel text;
  v_sexo text;

  v_cep text;
  v_rua text;
  v_numero text;
  v_complemento text;
  v_bairro text;
  v_cidade text;
  v_estado text;
  v_lat double precision;
  v_lng double precision;

  v_doc_tipo text;
  v_doc_frente text;
  v_doc_verso text;
  v_selfie_doc text;
  v_cnh_frente text;
  v_cnh_verso text;
  v_cnh_selfie text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para sincronizar perfil' USING ERRCODE = '42501';
  END IF;

  -- Verifica trava de imutabilidade de sexo/gênero pós-KYC aprovado (Moto ou Carro)
  SELECT (
    EXISTS (SELECT 1 FROM public.prestador_mototaxi WHERE user_id = v_uid AND kyc_status = 'approved')
    OR EXISTS (SELECT 1 FROM public.prestador_carro WHERE user_id = v_uid AND kyc_status = 'approved')
  ) INTO v_gender_locked;

  v_nome := nullif(trim(COALESCE(v_payload->>'nome_completo', v_payload->>'name', v_payload->>'nome')), '');
  v_cpf := nullif(regexp_replace(COALESCE(v_payload->>'cpf', ''), '\D', '', 'g'), '');
  v_dob_raw := nullif(trim(COALESCE(v_payload->>'data_nascimento', '')), '');
  IF v_dob_raw ~ '^\d{4}-\d{2}-\d{2}' THEN
    v_dob := left(v_dob_raw, 10)::date;
  END IF;
  v_email := nullif(lower(trim(COALESCE(v_payload->>'email', ''))), '');
  v_tel := nullif(trim(COALESCE(v_payload->>'telefone', v_payload->>'phone')), '');
  v_sexo := public._normalize_canonical_gender(COALESCE(v_payload->>'sexo', v_payload->>'genero'));

  v_cep := nullif(trim(COALESCE(v_payload->>'cep', '')), '');
  v_rua := nullif(trim(COALESCE(v_payload->>'rua', v_payload->>'logradouro')), '');
  v_numero := nullif(trim(COALESCE(v_payload->>'numero', '')), '');
  v_complemento := nullif(trim(COALESCE(v_payload->>'complemento', '')), '');
  v_bairro := nullif(trim(COALESCE(v_payload->>'bairro', v_payload->>'bairro_moradia')), '');
  v_cidade := nullif(trim(COALESCE(v_payload->>'cidade', '')), '');
  v_estado := nullif(upper(trim(COALESCE(v_payload->>'estado', v_payload->>'uf'))), '');

  BEGIN
    IF v_payload ? 'latitude' AND nullif(trim(v_payload->>'latitude'), '') IS NOT NULL THEN
      v_lat := (v_payload->>'latitude')::double precision;
    END IF;
    IF v_payload ? 'longitude' AND nullif(trim(v_payload->>'longitude'), '') IS NOT NULL THEN
      v_lng := (v_payload->>'longitude')::double precision;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_lat := NULL;
    v_lng := NULL;
  END;

  v_doc_tipo := nullif(lower(trim(COALESCE(v_payload->>'doc_tipo', ''))), '');
  IF v_doc_tipo IS NOT NULL AND v_doc_tipo NOT IN ('rg', 'cnh', 'passaporte', 'rne') THEN
    v_doc_tipo := NULL;
  END IF;
  v_doc_frente := nullif(trim(COALESCE(v_payload->>'doc_frente_url', '')), '');
  v_doc_verso  := nullif(trim(COALESCE(v_payload->>'doc_verso_url', '')), '');
  v_selfie_doc := nullif(trim(COALESCE(v_payload->>'selfie_doc_url', '')), '');
  v_cnh_frente := nullif(trim(COALESCE(v_payload->>'cnh_frente_url', '')), '');
  v_cnh_verso  := nullif(trim(COALESCE(v_payload->>'cnh_verso_url', '')), '');
  v_cnh_selfie := nullif(trim(COALESCE(v_payload->>'cnh_selfie_url', '')), '');

  -- Se veio CNH mas não doc genérico, espelha nos campos genéricos também
  v_doc_frente := COALESCE(v_doc_frente, v_cnh_frente);
  v_doc_verso  := COALESCE(v_doc_verso, v_cnh_verso);
  v_selfie_doc := COALESCE(v_selfie_doc, v_cnh_selfie);
  IF v_doc_tipo = 'cnh' THEN
    v_cnh_frente := COALESCE(v_cnh_frente, v_doc_frente);
    v_cnh_verso  := COALESCE(v_cnh_verso, v_doc_verso);
    v_cnh_selfie := COALESCE(v_cnh_selfie, v_selfie_doc);
  END IF;

  -- Atualiza diretamente quando o perfil já existe (evita violação de NOT NULL em name em updates parciais)
  UPDATE public.profiles
  SET
    name            = COALESCE(v_nome, name),
    cpf             = COALESCE(v_cpf, cpf),
    data_nascimento = COALESCE(v_dob, data_nascimento),
    email           = COALESCE(v_email, email),
    phone           = COALESCE(v_tel, phone),
    genero          = CASE
                        WHEN v_gender_locked THEN genero
                        ELSE COALESCE(v_sexo, genero)
                      END,
    cep             = COALESCE(v_cep, cep),
    rua             = COALESCE(v_rua, rua),
    numero          = COALESCE(v_numero, numero),
    complemento     = COALESCE(v_complemento, complemento),
    bairro          = COALESCE(v_bairro, bairro),
    bairro_moradia  = COALESCE(v_bairro, bairro_moradia),
    cidade          = COALESCE(v_cidade, cidade),
    estado          = COALESCE(v_estado, estado),
    latitude        = COALESCE(v_lat, latitude),
    longitude       = COALESCE(v_lng, longitude),
    doc_tipo        = COALESCE(v_doc_tipo, doc_tipo),
    doc_frente_url  = COALESCE(v_doc_frente, doc_frente_url),
    doc_verso_url   = COALESCE(v_doc_verso, doc_verso_url),
    selfie_doc_url  = COALESCE(v_selfie_doc, selfie_doc_url),
    cnh_frente_url  = COALESCE(v_cnh_frente, cnh_frente_url),
    cnh_verso_url   = COALESCE(v_cnh_verso, cnh_verso_url),
    cnh_selfie_url  = COALESCE(v_cnh_selfie, cnh_selfie_url),
    kyc_docs_updated_at = CASE
      WHEN COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc, v_cnh_frente, v_cnh_verso, v_cnh_selfie) IS NOT NULL THEN now()
      ELSE kyc_docs_updated_at
    END,
    updated_at      = now()
  WHERE id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id, name, cpf, data_nascimento, email, phone, genero,
      cep, rua, numero, complemento, bairro, bairro_moradia, cidade, estado, latitude, longitude,
      doc_tipo, doc_frente_url, doc_verso_url, selfie_doc_url,
      cnh_frente_url, cnh_verso_url, cnh_selfie_url,
      kyc_docs_updated_at, updated_at
    )
    VALUES (
      v_uid,
      COALESCE(
        v_nome,
        (SELECT COALESCE(nullif(trim(raw_user_meta_data->>'nome'), ''), nullif(trim(raw_user_meta_data->>'full_name'), ''), split_part(email, '@', 1), 'Usuário UBT') FROM auth.users WHERE id = v_uid),
        'Usuário UBT'
      ),
      v_cpf,
      v_dob,
      v_email,
      v_tel,
      CASE WHEN v_gender_locked THEN NULL ELSE v_sexo END,
      v_cep,
      v_rua,
      v_numero,
      v_complemento,
      v_bairro,
      v_bairro,
      v_cidade,
      v_estado,
      v_lat,
      v_lng,
      v_doc_tipo,
      v_doc_frente,
      v_doc_verso,
      v_selfie_doc,
      v_cnh_frente,
      v_cnh_verso,
      v_cnh_selfie,
      CASE WHEN COALESCE(v_doc_frente, v_doc_verso, v_selfie_doc, v_cnh_frente, v_cnh_verso, v_cnh_selfie) IS NOT NULL THEN now() ELSE NULL END,
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- Espelha em public.usuarios sem nunca sobrescrever valores preenchidos por vazio
  UPDATE public.usuarios
  SET
    nome           = COALESCE(v_nome, nome),
    cpf            = COALESCE(v_cpf, cpf),
    telefone       = COALESCE(v_tel, telefone),
    email          = COALESCE(v_email, email),
    bairro         = COALESCE(v_bairro, bairro),
    bairro_moradia = COALESCE(v_bairro, bairro_moradia),
    updated_at     = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'gender_locked_by_kyc', v_gender_locked
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_canonical_prefill_data() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_my_canonical_profile_data(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
