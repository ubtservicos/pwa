-- v1.21.0 (Fase A — Ambulantes): Segurança RLS, Seed Canônico de produtos_padrao, tipo_estrutura 'outro' e Depreciação Documental de Tabelas Legadas
-- Idempotente para Homologação (xqujubbqcfqxkfczbidq) e Produção (bfqidoduceusbqlnrsol)

-- ============================================================================
-- 1. SEGURANÇA RLS EM public.ambulante_cardapios_padrao
-- ============================================================================
ALTER TABLE public.ambulante_cardapios_padrao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all ambulante_cardapios_padrao" ON public.ambulante_cardapios_padrao;
DROP POLICY IF EXISTS "Allow public read ambulante_cardapio" ON public.ambulante_cardapios_padrao;
DROP POLICY IF EXISTS "Public Read ambulante_cardapios_padr" ON public.ambulante_cardapios_padrao;
DROP POLICY IF EXISTS "ambulante_cardapios_padrao_public_select" ON public.ambulante_cardapios_padrao;
DROP POLICY IF EXISTS "ambulante_cardapios_padrao_admin_write" ON public.ambulante_cardapios_padrao;

CREATE POLICY "ambulante_cardapios_padrao_public_select"
  ON public.ambulante_cardapios_padrao
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "ambulante_cardapios_padrao_admin_write"
  ON public.ambulante_cardapios_padrao
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ============================================================================
-- 2. SEED CANÔNICO IDEMPOTENTE (fornecedores_padrao + 31 produtos_padrao)
--    Zero dados de usuários e zero URLs específicas de ambiente.
-- ============================================================================
INSERT INTO public.fornecedores_padrao (id, nome_marca, logo_url, ativo)
VALUES
  ('565ca31a-31a9-4a8e-b16c-14d652a42002', 'Oggi', NULL, true),
  ('737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Frutverão', NULL, true),
  ('8581bff9-4071-48f6-8053-dd86a03006d9', 'Kibon', NULL, true),
  ('8c8e4658-8795-4c2f-984d-bc5e888cb85c', 'Napoleta', NULL, true),
  ('9978a4de-affd-4ab9-ac3a-6dbddeb2410d', 'Ky-sabor', NULL, true),
  ('a6a6248d-d488-400f-9188-d85f15bcbf1a', 'Nestlé', NULL, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.produtos_padrao (id, id_fornecedor, nome_produto, descricao, categoria, subcategoria, preco_sugerido, imagem_url, ativo)
VALUES
  ('0774cefa-3162-4f84-b197-6be8899ce521', '9978a4de-affd-4ab9-ac3a-6dbddeb2410d', 'Açaí Turbo 300ml no Pote', 'Pote individual com xarope de guaraná.', 'Açaí', 'Geral', 15, 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?w=300&auto=format&fit=crop&q=80', true),
  ('3dde26b1-35f8-4ad4-9104-c6f5afbd9127', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Copo de Açaí Frutverão 300ml', 'Açaí puro batido no ponto para a praia.', 'Açaí', 'Geral', 14, 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?w=300&auto=format&fit=crop&q=80', true),
  ('2b0bfa93-1dd0-42a6-9612-ec4f428ff211', '9978a4de-affd-4ab9-ac3a-6dbddeb2410d', 'Picolé Ky-sabor Açaí c/ Banana', 'Picolé refrescante de açaí natural batido.', 'Açaí', 'Geral', 7, 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?w=300&auto=format&fit=crop&q=80', true),
  ('cd1e9e9f-482b-4172-a660-3e966eb10153', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Cornetto Crocante', 'Casquinha waffer recheada com pontinha de chocolate.', 'Cones & Casquinhas', 'Geral', 12, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('cee7f637-551e-46af-8562-b7c9604b8362', '565ca31a-31a9-4a8e-b16c-14d652a42002', 'Paleta Mexicana Oggi Morango Recheado', 'Paleta recheada com leite condensado cremoso.', 'Paletas', 'Geral', 11, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('6c3b0ab6-3c67-4a07-9a2b-e872f50a930b', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Chicabon', 'O clássico sabor de chocolate e malte inconfundível.', 'Picolés Cremosos', 'Geral', 7.5, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('7955e52c-8d55-4465-98b1-0531641aaa56', 'a6a6248d-d488-400f-9188-d85f15bcbf1a', 'Nescau Max Cereal', 'Energia do Nescau gelado no palito.', 'Picolés Cremosos', 'Geral', 8, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('2a08d894-8e2a-4149-879e-c12b18e7a102', '9978a4de-affd-4ab9-ac3a-6dbddeb2410d', 'Picolé Ky-sabor Milho Verde', 'Sabor clássico de praia com milho verde cremoso.', 'Picolés Cremosos', 'Geral', 6, 'https://images.unsplash.com/photo-1576506295286-5cda18df43e7?w=300&auto=format&fit=crop&q=80', true),
  ('a79e09b6-fef3-424a-b39f-5c7772cd3e98', '8c8e4658-8795-4c2f-984d-bc5e888cb85c', 'Picolé Napoleta Doce de Leite Viçosa', 'Doce de leite mineiro tradicional cremosaço.', 'Picolés Cremosos', 'Geral', 8, 'https://images.unsplash.com/photo-1576506295286-5cda18df43e7?w=300&auto=format&fit=crop&q=80', true),
  ('4472c802-d446-4504-b396-135c62bef925', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Fruttare Limão', 'Picolé de fruta refrescante com suco de verdade.', 'Picolés de Fruta', 'Geral', 7, 'https://images.unsplash.com/photo-1488900128323-21503983a07e?w=300&auto=format&fit=crop&q=80', true),
  ('fc9ca92e-82f9-4bb5-8ba9-34a84e99843c', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Fruttare Uva', 'Refresco puro de uva natural.', 'Picolés de Fruta', 'Geral', 7, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('91f474ac-fc3d-4412-992b-4d9e04bf04be', 'a6a6248d-d488-400f-9188-d85f15bcbf1a', 'La Frutta Coco', 'Feito com pedacinhos de coco natural.', 'Picolés de Fruta', 'Geral', 7, 'https://images.unsplash.com/photo-1576506295286-5cda18df43e7?w=300&auto=format&fit=crop&q=80', true),
  ('7b72f56a-50da-4127-ad2b-e7902fd88686', 'a6a6248d-d488-400f-9188-d85f15bcbf1a', 'La Frutta Manga', 'Manga fresca pura polpa.', 'Picolés de Fruta', 'Geral', 7, 'https://images.unsplash.com/photo-1488900128323-21503983a07e?w=300&auto=format&fit=crop&q=80', true),
  ('9856cc8a-0510-4373-9145-65a80734aca7', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Picolé de Fruta Limão', 'Refrescante feito com suco natural de limão taiti.', 'Picolés de Fruta', 'Geral', 5, 'https://images.unsplash.com/photo-1488900128323-21503983a07e?w=300&auto=format&fit=crop&q=80', true),
  ('66c9f275-2c31-4296-83a6-163311ea64b6', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Picolé de Fruta Maracujá', 'Maracujá fresco com sementinhas crocantes.', 'Picolés de Fruta', 'Geral', 5, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('1b0b7c92-42a8-4b43-b0e1-ebf305f40896', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Picolé de Fruta Uva', 'Puro sabor da uva natural geladinha.', 'Picolés de Fruta', 'Geral', 5, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('d050b758-0153-4095-9798-d6efb63ee314', '9978a4de-affd-4ab9-ac3a-6dbddeb2410d', 'Picolé Ky-sabor Abacaxi c/ Hortelã', 'Super refrescante para dias de calor intenso.', 'Picolés de Fruta', 'Geral', 5.5, 'https://images.unsplash.com/photo-1488900128323-21503983a07e?w=300&auto=format&fit=crop&q=80', true),
  ('3b3416de-7428-4e73-96d9-a16040c5e814', '565ca31a-31a9-4a8e-b16c-14d652a42002', 'Picolé Oggi Frutas Groselha', 'Sabor nostálgico e refrescante.', 'Picolés de Fruta', 'Geral', 4.5, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('f382b94d-a6d4-4c2f-a06d-d57922992209', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Picolé Especial Coco Queimado', 'Coco queimado artesanal super cremoso.', 'Picolés Especiais', 'Geral', 7, 'https://images.unsplash.com/photo-1576506295286-5cda18df43e7?w=300&auto=format&fit=crop&q=80', true),
  ('1878bb7f-fbe7-40a9-a8f6-873f666a3ac0', '8c8e4658-8795-4c2f-984d-bc5e888cb85c', 'Picolé Napoleta Morango com Leite Condensado', 'Picolé recheado estilo paleta.', 'Picolés Especiais', 'Geral', 8.5, 'https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?w=300&auto=format&fit=crop&q=80', true),
  ('1b53f8e9-859e-4f2a-8eb7-62f27cf0777c', '8c8e4658-8795-4c2f-984d-bc5e888cb85c', 'Picolé Napoleta Ninho Trufado', 'Leite ninho com recheio de trufa de avelã.', 'Picolés Especiais', 'Geral', 9, 'https://images.unsplash.com/photo-1560008511-11c63416e52d?w=300&auto=format&fit=crop&q=80', true),
  ('677f9973-56f3-4cb4-9dd4-61862241320a', '565ca31a-31a9-4a8e-b16c-14d652a42002', 'Picolé Oggi Delícias de Minas Queijo c/ Goiabada', 'Combinação clássica mineira Romeu e Julieta.', 'Picolés Especiais', 'Geral', 7.5, 'https://images.unsplash.com/photo-1560008511-11c63416e52d?w=300&auto=format&fit=crop&q=80', true),
  ('5d30ad4f-9b9b-4811-94e1-cf08adf79a9d', 'a6a6248d-d488-400f-9188-d85f15bcbf1a', 'Sem Parar', 'Picolé recheado com calda crocante de chocolate.', 'Picolés Especiais', 'Geral', 9, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('6990090b-f6a6-4d7c-9377-324e1840a684', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Tablito', 'Baunilha recheada com barra de chocolate maciça.', 'Picolés Especiais', 'Geral', 9, 'https://images.unsplash.com/photo-1560008511-11c63416e52d?w=300&auto=format&fit=crop&q=80', true),
  ('ea5bf4d8-788f-41e1-8531-0c456cb14470', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Magnum Branco & Cookies', 'Chocolate branco com pedaços crocantes de cookies.', 'Picolés Premium', 'Geral', 16, 'https://images.unsplash.com/photo-1576506295286-5cda18df43e7?w=300&auto=format&fit=crop&q=80', true),
  ('6f0e27c8-2680-4389-b3e8-9baa57a16214', '8581bff9-4071-48f6-8053-dd86a03006d9', 'Magnum Clássico', 'Sorvete de baunilha coberto com chocolate belga crocante.', 'Picolés Premium', 'Geral', 16, 'https://images.unsplash.com/photo-1560008511-11c63416e52d?w=300&auto=format&fit=crop&q=80', true),
  ('cf997732-b231-46c9-bf68-e137aae4c4da', 'a6a6248d-d488-400f-9188-d85f15bcbf1a', 'Mega Clássico', 'Sorvete cremoso com cobertura grossa de chocolate Nestlé.', 'Picolés Premium', 'Geral', 15, 'https://images.unsplash.com/photo-1560008511-11c63416e52d?w=300&auto=format&fit=crop&q=80', true),
  ('38aab06a-dfcf-46a8-9fbd-9c89b5c8533a', '8c8e4658-8795-4c2f-984d-bc5e888cb85c', 'Pote Napoleta Artesanal 500ml', 'Sorvete artesanal de massa no pote térmico.', 'Potes & Massas', 'Geral', 22, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('b0e7d201-69b2-4682-bd15-684a6c08a2b2', '565ca31a-31a9-4a8e-b16c-14d652a42002', 'Pote Oggi Família 1.5L', 'Pote grande para compartilhar na praia ou pousada.', 'Potes & Massas', 'Geral', 26, 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=300&auto=format&fit=crop&q=80', true),
  ('aa05a729-90c9-45a8-980d-f5caf1e02c3e', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Banana com Avelã', NULL, 'Sorvete', 'Paleta Mexicana', 18, NULL, true),
  ('e64453b1-00ac-4d86-ad28-3fb24864ce2f', '737a7c6c-4c92-4e1c-9821-c78a0a880b8f', 'Abacaxi', '', 'Tropical', 'Geral', 6, NULL, true)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 3. SUPORTE A tipo_estrutura = 'outro' NA CONSTRAINT E EM submit_ambulante_kyc
-- ============================================================================
ALTER TABLE public.prestador_ambulante
  DROP CONSTRAINT IF EXISTS prestador_ambulante_tipo_estrutura_check;

ALTER TABLE public.prestador_ambulante
  ADD CONSTRAINT prestador_ambulante_tipo_estrutura_check
  CHECK (
    tipo_estrutura IS NULL
    OR tipo_estrutura = ANY (ARRAY['carrinho'::text, 'barraca'::text, 'isopor'::text, 'ponto_fixo'::text, 'outro'::text])
  );

CREATE OR REPLACE FUNCTION public.submit_ambulante_kyc(p_nome_comercial text, p_cpf text, p_telefone text, p_chave_pix text, p_modalidades text[] DEFAULT ARRAY['entrega'::text, 'retirada'::text], p_praia_referencia text DEFAULT NULL::text, p_ponto_referencia text DEFAULT NULL::text, p_delivery_fee numeric DEFAULT 0.00, p_rg_cnh_frente_url text DEFAULT NULL::text, p_rg_cnh_verso_url text DEFAULT NULL::text, p_selfie_url text DEFAULT NULL::text, p_possui_alvara boolean DEFAULT false, p_alvara_numero text DEFAULT NULL::text, p_alvara_validade date DEFAULT NULL::date, p_alvara_photo_url text DEFAULT NULL::text, p_possui_vigilancia_sanitaria boolean DEFAULT false, p_vigilancia_photo_url text DEFAULT NULL::text, p_tipo_estrutura text DEFAULT NULL::text, p_estrutura_photo_url text DEFAULT NULL::text, p_mei_cnpj text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_fee numeric(10, 2);
  v_modalidades text[];
  v_tipo text;
  v_row public.prestador_ambulante%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(p_nome_comercial), '') IS NULL THEN
    RAISE EXCEPTION 'Nome comercial é obrigatório.' USING ERRCODE = '22023';
  END IF;

  v_fee := GREATEST(0, ROUND(COALESCE(p_delivery_fee, 0)::numeric, 2));
  v_modalidades := CASE
    WHEN p_modalidades IS NULL OR array_length(p_modalidades, 1) IS NULL
      THEN ARRAY['entrega'::text, 'retirada'::text]
    ELSE p_modalidades
  END;
  v_tipo := CASE
    WHEN NULLIF(BTRIM(p_tipo_estrutura), '') IS NULL THEN NULL
    WHEN lower(BTRIM(p_tipo_estrutura)) IN ('carrinho', 'barraca', 'isopor', 'ponto_fixo', 'outro')
      THEN lower(BTRIM(p_tipo_estrutura))
    ELSE NULL
  END;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.usuarios (id, email, nome, telefone, cpf, chave_pix, role, status)
  VALUES (
    v_uid,
    COALESCE(v_email, v_uid::text || '@ubt.app'),
    BTRIM(p_nome_comercial),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_cpf), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    'prestador',
    'active'
  )
  ON CONFLICT (id) DO UPDATE SET
    telefone = COALESCE(NULLIF(BTRIM(p_telefone), ''), public.usuarios.telefone),
    cpf = COALESCE(NULLIF(BTRIM(p_cpf), ''), public.usuarios.cpf),
    chave_pix = COALESCE(NULLIF(BTRIM(p_chave_pix), ''), public.usuarios.chave_pix),
    updated_at = now();

  INSERT INTO public.prestador_ambulante (
    user_id,
    nome_comercial,
    cpf,
    telefone,
    chave_pix,
    modalidades,
    praia_referencia,
    ponto_referencia,
    delivery_fee,
    rg_cnh_frente_url,
    rg_cnh_verso_url,
    selfie_url,
    kyc_status,
    possui_alvara,
    alvara_numero,
    alvara_validade,
    alvara_photo_url,
    possui_vigilancia_sanitaria,
    vigilancia_photo_url,
    tipo_estrutura,
    estrutura_photo_url,
    mei_cnpj
  ) VALUES (
    v_uid,
    BTRIM(p_nome_comercial),
    NULLIF(BTRIM(p_cpf), ''),
    NULLIF(BTRIM(p_telefone), ''),
    NULLIF(BTRIM(p_chave_pix), ''),
    v_modalidades,
    NULLIF(BTRIM(p_praia_referencia), ''),
    NULLIF(BTRIM(p_ponto_referencia), ''),
    v_fee,
    NULLIF(BTRIM(p_rg_cnh_frente_url), ''),
    NULLIF(BTRIM(p_rg_cnh_verso_url), ''),
    NULLIF(BTRIM(p_selfie_url), ''),
    'pending',
    COALESCE(p_possui_alvara, false),
    NULLIF(BTRIM(p_alvara_numero), ''),
    p_alvara_validade,
    NULLIF(BTRIM(p_alvara_photo_url), ''),
    COALESCE(p_possui_vigilancia_sanitaria, false),
    NULLIF(BTRIM(p_vigilancia_photo_url), ''),
    v_tipo,
    NULLIF(BTRIM(p_estrutura_photo_url), ''),
    NULLIF(BTRIM(p_mei_cnpj), '')
  )
  ON CONFLICT (user_id) DO UPDATE SET
    nome_comercial = EXCLUDED.nome_comercial,
    cpf = COALESCE(EXCLUDED.cpf, public.prestador_ambulante.cpf),
    telefone = COALESCE(EXCLUDED.telefone, public.prestador_ambulante.telefone),
    chave_pix = COALESCE(EXCLUDED.chave_pix, public.prestador_ambulante.chave_pix),
    modalidades = EXCLUDED.modalidades,
    praia_referencia = COALESCE(EXCLUDED.praia_referencia, public.prestador_ambulante.praia_referencia),
    ponto_referencia = COALESCE(EXCLUDED.ponto_referencia, public.prestador_ambulante.ponto_referencia),
    delivery_fee = EXCLUDED.delivery_fee,
    rg_cnh_frente_url = COALESCE(EXCLUDED.rg_cnh_frente_url, public.prestador_ambulante.rg_cnh_frente_url),
    rg_cnh_verso_url = COALESCE(EXCLUDED.rg_cnh_verso_url, public.prestador_ambulante.rg_cnh_verso_url),
    selfie_url = COALESCE(EXCLUDED.selfie_url, public.prestador_ambulante.selfie_url),
    kyc_status = CASE
      WHEN public.prestador_ambulante.kyc_status = 'approved' THEN 'approved'
      ELSE 'pending'
    END,
    possui_alvara = EXCLUDED.possui_alvara,
    alvara_numero = COALESCE(EXCLUDED.alvara_numero, public.prestador_ambulante.alvara_numero),
    alvara_validade = COALESCE(EXCLUDED.alvara_validade, public.prestador_ambulante.alvara_validade),
    alvara_photo_url = COALESCE(EXCLUDED.alvara_photo_url, public.prestador_ambulante.alvara_photo_url),
    possui_vigilancia_sanitaria = EXCLUDED.possui_vigilancia_sanitaria,
    vigilancia_photo_url = COALESCE(EXCLUDED.vigilancia_photo_url, public.prestador_ambulante.vigilancia_photo_url),
    tipo_estrutura = COALESCE(EXCLUDED.tipo_estrutura, public.prestador_ambulante.tipo_estrutura),
    estrutura_photo_url = COALESCE(EXCLUDED.estrutura_photo_url, public.prestador_ambulante.estrutura_photo_url),
    mei_cnpj = COALESCE(EXCLUDED.mei_cnpj, public.prestador_ambulante.mei_cnpj),
    updated_at = now()
  RETURNING * INTO v_row;

  -- Sincroniza taxa e referência caso já exista sessão criada
  UPDATE public.ambulante_sessions
  SET
    delivery_fee = v_row.delivery_fee,
    praia_referencia = COALESCE(v_row.praia_referencia, praia_referencia),
    ponto_referencia = COALESCE(v_row.ponto_referencia, ponto_referencia),
    updated_at = now()
  WHERE prestador_id = v_uid;

  RETURN to_jsonb(v_row);
END;
$function$
;

-- ============================================================================
-- 4. HIGIENE NÃO DESTRUTIVA DE TABELAS LEGADAS (APENAS COMMENT DEPRECATED)
-- ============================================================================
COMMENT ON TABLE public.ambulante_messages IS 'DEPRECATED (v1.21.0): tabela legada substituída por public.ambulante_mensagens. Não remover até Fase B/limpeza final.';
COMMENT ON TABLE public.ambulante_session_produtos IS 'DEPRECATED (v1.21.0): tabela legada substituída por public.estoque_ambulante. Não remover até Fase B/limpeza final.';
COMMENT ON TABLE public.ambulante_pedidos IS 'DEPRECATED (v1.21.0): tabela legada substituída por public.pedidos + public.pedido_itens. Não remover até Fase B/limpeza final.';

NOTIFY pgrst, 'reload schema';
