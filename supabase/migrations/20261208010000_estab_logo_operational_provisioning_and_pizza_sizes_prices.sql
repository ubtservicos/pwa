-- =============================================================================
-- v1.36.4: Logotipo do Estabelecimento, Preços por Tamanho em Pizzas,
--          Auto-Provisionamento Operacional PJ e Configuração Operacional Editável
-- Migration 100% idempotente (HML & PROD)
-- =============================================================================

-- 1. Logotipo do Estabelecimento em public.estabelecimentos
ALTER TABLE public.estabelecimentos
  ADD COLUMN IF NOT EXISTS logo_url text;

-- 2. Preços por tamanho em public.prestador_pizza_cardapio_config
--    (ex.: {"broto": 32.00, "media": 45.00, "grande": 55.00, "familia": 68.00})
--    mantendo preco_venda sincronizado com o tamanho padrão (grande ou 1º tamanho ativo)
ALTER TABLE public.prestador_pizza_cardapio_config
  ADD COLUMN IF NOT EXISTS precos_tamanhos jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. Atualiza public.admin_update_establishment para permitir atualizar logo_url
--    preservando integralmente a trava gestor_only_forbidden (gestao / is_admin())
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
    logo_url = CASE WHEN p_patch ? 'logo_url' THEN NULLIF(trim(p_patch->>'logo_url'), '') ELSE logo_url END,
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

-- 4. RPC de Auto-Provisionamento Operacional PJ (cria prestador_pizza / prestador_adega
--    e semeia o cardápio padrão de 57 itens de Pizzas ou 122 itens de Adegas de forma idempotente)
CREATE OR REPLACE FUNCTION public.ensure_establishment_operational_profile(
  p_estabelecimento_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_est public.estabelecimentos%ROWTYPE;
  v_owner_id uuid;
  v_cat text;
  v_seeded integer := 0;
  v_total integer := 0;
  v_pizza_row public.prestador_pizza%ROWTYPE;
  v_adega_row public.prestador_adega%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.is_establishment_member(p_estabelecimento_id)
    OR public.is_admin()
    OR v_email = 'fepasantander@gmail.com'
  ) THEN
    RAISE EXCEPTION 'permission_denied: Acesso restrito aos membros deste estabelecimento ou Administradores UBT.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_est
  FROM public.estabelecimentos
  WHERE id = p_estabelecimento_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'establishment_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_owner_id := v_est.owner_user_id;
  IF v_owner_id IS NULL THEN
    SELECT em.user_id INTO v_owner_id
    FROM public.estabelecimento_memberships em
    WHERE em.estabelecimento_id = p_estabelecimento_id
      AND em.ativo = true
    ORDER BY CASE em.role
      WHEN 'gestao' THEN 1
      WHEN 'gerencia' THEN 2
      WHEN 'colaborador' THEN 3
      ELSE 4
    END
    LIMIT 1;
  END IF;
  IF v_owner_id IS NULL THEN
    v_owner_id := v_caller;
  END IF;

  IF v_est.owner_user_id IS NULL AND v_owner_id IS NOT NULL THEN
    UPDATE public.estabelecimentos
    SET owner_user_id = v_owner_id, updated_at = now()
    WHERE id = p_estabelecimento_id;
  END IF;

  v_cat := lower(trim(coalesce(v_est.categoria_principal, '')));

  IF v_cat IN ('pizzas', 'pizza', 'pizzaria') THEN
    INSERT INTO public.prestador_pizza (
      user_id,
      nome_fantasia,
      descricao,
      cnpj,
      inscricao_estadual,
      cep,
      rua,
      numero,
      bairro,
      cidade,
      estado,
      bairros_atendidos,
      horario_funcionamento,
      kyc_status,
      ativo,
      online,
      aceita_entrega,
      aceita_retirada,
      taxa_entrega,
      permite_meio_a_meio,
      tamanhos_ativos,
      tempo_medio_preparo_min
    )
    VALUES (
      v_owner_id,
      v_est.nome_fantasia,
      v_est.descricao,
      v_est.cnpj,
      v_est.inscricao_estadual,
      v_est.cep,
      v_est.rua,
      v_est.numero,
      v_est.bairro,
      COALESCE(NULLIF(trim(v_est.cidade), ''), 'Ubatuba'),
      COALESCE(NULLIF(trim(v_est.estado), ''), 'SP'),
      COALESCE(v_est.bairros_atendidos, '{}'::text[]),
      v_est.horario_funcionamento,
      CASE WHEN v_est.status = 'active' THEN 'approved' ELSE 'pending' END,
      (v_est.status = 'active'),
      COALESCE(v_est.aberto_para_pedidos, false),
      true,
      true,
      0,
      true,
      ARRAY['broto'::text, 'media'::text, 'grande'::text, 'familia'::text],
      40
    )
    ON CONFLICT (user_id) DO UPDATE SET
      nome_fantasia = COALESCE(NULLIF(trim(public.prestador_pizza.nome_fantasia), ''), EXCLUDED.nome_fantasia),
      updated_at = now()
    RETURNING * INTO v_pizza_row;

    -- Semeia de forma idempotente os 57 itens padrão do catálogo de Pizzas
    INSERT INTO public.prestador_pizza_cardapio_config (
      prestador_id,
      item_id,
      preco_venda,
      ativo,
      em_estoque,
      precos_tamanhos,
      updated_at
    )
    SELECT
      v_owner_id,
      ci.id,
      COALESCE(ci.preco_sugerido, 0),
      COALESCE(ci.ativo_padrao, true),
      true,
      '{}'::jsonb,
      now()
    FROM public.pizza_catalogo_itens ci
    WHERE ci.prestador_id IS NULL
    ON CONFLICT (prestador_id, item_id) DO NOTHING;

    GET DIAGNOSTICS v_seeded = ROW_COUNT;

    SELECT count(*)::integer INTO v_total
    FROM public.prestador_pizza_cardapio_config
    WHERE prestador_id = v_owner_id;

    RETURN jsonb_build_object(
      'ok', true,
      'provisioned', true,
      'categoria', 'pizzas',
      'provider_user_id', v_owner_id,
      'seeded_items_count', v_seeded,
      'total_items_count', v_total,
      'config', to_jsonb(v_pizza_row)
    );
  END IF;

  IF v_cat IN ('adegas', 'adega') THEN
    INSERT INTO public.prestador_adega (
      user_id,
      nome_fantasia,
      descricao,
      cnpj,
      inscricao_estadual,
      cep,
      rua,
      numero,
      bairro,
      cidade,
      estado,
      bairros_atendidos,
      horario_funcionamento,
      kyc_status,
      ativo,
      online,
      aceita_entrega,
      aceita_retirada,
      taxa_entrega
    )
    VALUES (
      v_owner_id,
      v_est.nome_fantasia,
      v_est.descricao,
      v_est.cnpj,
      v_est.inscricao_estadual,
      v_est.cep,
      v_est.rua,
      v_est.numero,
      v_est.bairro,
      COALESCE(NULLIF(trim(v_est.cidade), ''), 'Ubatuba'),
      COALESCE(NULLIF(trim(v_est.estado), ''), 'SP'),
      COALESCE(v_est.bairros_atendidos, '{}'::text[]),
      v_est.horario_funcionamento,
      CASE WHEN v_est.status = 'active' THEN 'approved' ELSE 'pending' END,
      (v_est.status = 'active'),
      COALESCE(v_est.aberto_para_pedidos, false),
      true,
      true,
      0
    )
    ON CONFLICT (user_id) DO UPDATE SET
      nome_fantasia = COALESCE(NULLIF(trim(public.prestador_adega.nome_fantasia), ''), EXCLUDED.nome_fantasia),
      updated_at = now()
    RETURNING * INTO v_adega_row;

    -- Semeia de forma idempotente os 122 itens padrão do catálogo de Adegas
    INSERT INTO public.prestador_adega_cardapio_config (
      prestador_id,
      item_id,
      preco_venda,
      ativo,
      em_estoque,
      updated_at
    )
    SELECT
      v_owner_id,
      ci.id,
      COALESCE(ci.preco_sugerido, 0),
      COALESCE(ci.ativo_padrao, true),
      true,
      now()
    FROM public.adega_catalogo_itens ci
    WHERE ci.prestador_id IS NULL
    ON CONFLICT (prestador_id, item_id) DO NOTHING;

    GET DIAGNOSTICS v_seeded = ROW_COUNT;

    SELECT count(*)::integer INTO v_total
    FROM public.prestador_adega_cardapio_config
    WHERE prestador_id = v_owner_id;

    RETURN jsonb_build_object(
      'ok', true,
      'provisioned', true,
      'categoria', 'adegas',
      'provider_user_id', v_owner_id,
      'seeded_items_count', v_seeded,
      'total_items_count', v_total,
      'config', to_jsonb(v_adega_row)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'provisioned', false,
    'categoria', v_cat,
    'provider_user_id', v_owner_id,
    'seeded_items_count', 0,
    'total_items_count', 0
  );
END;
$function$;

-- 5. RPC de Configuração Operacional do Estabelecimento
--    Acesso estrito: gestao, gerencia ou is_admin() (bloqueia colaborador e prestador)
CREATE OR REPLACE FUNCTION public.establishment_update_operational_config(
  p_estabelecimento_id uuid,
  p_config jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_can_edit boolean := false;
  v_provision jsonb;
  v_cat text;
  v_owner_id uuid;
  v_faz_entrega boolean;
  v_faz_retirada boolean;
  v_taxa_entrega numeric;
  v_meio_a_meio boolean;
  v_tamanhos text[];
  v_tempo_preparo integer;
  v_pizza_updated public.prestador_pizza%ROWTYPE;
  v_adega_updated public.prestador_adega%ROWTYPE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  v_can_edit :=
    public.is_admin()
    OR v_email = 'fepasantander@gmail.com'
    OR EXISTS (
      SELECT 1
      FROM public.estabelecimento_memberships em
      WHERE em.estabelecimento_id = p_estabelecimento_id
        AND em.user_id = v_caller
        AND em.ativo = true
        AND em.role IN ('gestao', 'gerencia')
    );

  IF NOT v_can_edit THEN
    RAISE EXCEPTION 'permission_denied: Apenas Gestor ou Gerente podem editar configurações operacionais do estabelecimento.'
      USING ERRCODE = '42501';
  END IF;

  -- Garante que o perfil operacional e o cardápio padrão existam antes de atualizar
  v_provision := public.ensure_establishment_operational_profile(p_estabelecimento_id);
  v_cat := coalesce(v_provision->>'categoria', '');
  v_owner_id := (v_provision->>'provider_user_id')::uuid;

  IF p_config ? 'faz_entrega' THEN
    v_faz_entrega := (p_config->>'faz_entrega')::boolean;
  ELSIF p_config ? 'aceita_entrega' THEN
    v_faz_entrega := (p_config->>'aceita_entrega')::boolean;
  END IF;

  IF p_config ? 'faz_retirada' THEN
    v_faz_retirada := (p_config->>'faz_retirada')::boolean;
  ELSIF p_config ? 'aceita_retirada' THEN
    v_faz_retirada := (p_config->>'aceita_retirada')::boolean;
  END IF;

  IF p_config ? 'taxa_entrega' AND NULLIF(trim(coalesce(p_config->>'taxa_entrega', '')), '') IS NOT NULL THEN
    v_taxa_entrega := GREATEST(0, (p_config->>'taxa_entrega')::numeric);
  END IF;

  IF v_cat = 'pizzas' THEN
    IF p_config ? 'aceita_meio_a_meio' THEN
      v_meio_a_meio := (p_config->>'aceita_meio_a_meio')::boolean;
    ELSIF p_config ? 'permite_meio_a_meio' THEN
      v_meio_a_meio := (p_config->>'permite_meio_a_meio')::boolean;
    END IF;

    IF p_config ? 'tamanhos_ativos' AND jsonb_typeof(p_config->'tamanhos_ativos') = 'array' THEN
      SELECT array_agg(DISTINCT val)
      INTO v_tamanhos
      FROM (
        SELECT lower(trim(t.val)) AS val
        FROM jsonb_array_elements_text(p_config->'tamanhos_ativos') AS t(val)
      ) sub
      WHERE val IN ('broto', 'media', 'grande', 'familia');

      IF v_tamanhos IS NULL OR array_length(v_tamanhos, 1) IS NULL THEN
        RAISE EXCEPTION 'invalid_tamanhos_ativos: Selecione pelo menos um tamanho válido.'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    IF p_config ? 'tempo_preparo_min' AND NULLIF(trim(coalesce(p_config->>'tempo_preparo_min', '')), '') IS NOT NULL THEN
      v_tempo_preparo := LEAST(240, GREATEST(5, (p_config->>'tempo_preparo_min')::integer));
    ELSIF p_config ? 'tempo_medio_preparo_min' AND NULLIF(trim(coalesce(p_config->>'tempo_medio_preparo_min', '')), '') IS NOT NULL THEN
      v_tempo_preparo := LEAST(240, GREATEST(5, (p_config->>'tempo_medio_preparo_min')::integer));
    END IF;

    UPDATE public.prestador_pizza
    SET
      aceita_entrega = COALESCE(v_faz_entrega, aceita_entrega),
      aceita_retirada = COALESCE(v_faz_retirada, aceita_retirada),
      taxa_entrega = COALESCE(v_taxa_entrega, taxa_entrega),
      permite_meio_a_meio = COALESCE(v_meio_a_meio, permite_meio_a_meio),
      tamanhos_ativos = COALESCE(v_tamanhos, tamanhos_ativos),
      tempo_medio_preparo_min = COALESCE(v_tempo_preparo, tempo_medio_preparo_min),
      updated_at = now()
    WHERE user_id = v_owner_id
    RETURNING * INTO v_pizza_updated;

    RETURN jsonb_build_object(
      'ok', true,
      'categoria', 'pizzas',
      'config', to_jsonb(v_pizza_updated)
    );
  END IF;

  IF v_cat = 'adegas' THEN
    UPDATE public.prestador_adega
    SET
      aceita_entrega = COALESCE(v_faz_entrega, aceita_entrega),
      aceita_retirada = COALESCE(v_faz_retirada, aceita_retirada),
      taxa_entrega = COALESCE(v_taxa_entrega, taxa_entrega),
      updated_at = now()
    WHERE user_id = v_owner_id
    RETURNING * INTO v_adega_updated;

    RETURN jsonb_build_object(
      'ok', true,
      'categoria', 'adegas',
      'config', to_jsonb(v_adega_updated)
    );
  END IF;

  RAISE EXCEPTION 'unsupported_establishment_category: Configure primeiro o segmento do estabelecimento (Pizzas ou Adegas).'
    USING ERRCODE = '22023';
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_establishment_operational_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_establishment_operational_profile(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.establishment_update_operational_config(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.establishment_update_operational_config(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
