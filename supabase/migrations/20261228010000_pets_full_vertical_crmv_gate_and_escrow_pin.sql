-- =============================================================================
-- UBT SERVIÇOS — v1.61.0: VERTICAL PETS COMPLETA (5 PILARES + TRAVA CRMV OPÇÃO 2
-- + ESCROW PIN 4 DÍGITOS + STORAGE pets-media) — 100% DDL PURA (ZERO SEEDS)
-- =============================================================================
-- Regras travadas pelo fundador:
--   • Opção 2 (Fail-Closed exclusivo para Veterinários):
--       - Casas de Ração, Pet Shops, Banho & Tosa, Dog Walker, Pet Sitter e
--         Creche/Hotel (PF ou PJ) operam imediatamente após cadastro/configuração.
--       - Veterinários & Vacinação (PF ou Clínica PJ) exigem aprovação explícita
--         de crmv_status = 'approved' pelo Admin antes de aparecer na aba
--         Veterinários ou aceitar agendamentos veterinários.
--       - Bloqueios disciplinares Admin (is_provider_account_allowed) valem p/ todos.
--   • Escrow + PIN 4 dígitos:
--       - pet_pedido (Casas de Ração/Pet Shops): frete 100% loja, PIN na entrega.
--       - pet_servico (Serviços & Veterinário): PIN no check-in.
--   • Adoção & Pet Perdido: 100% gratuito (R$ 0), moderação Admin.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Evolução de public.prestador_pet (Mix PF/PJ + CRMV Opção 2)
-- -----------------------------------------------------------------------------
ALTER TABLE public.prestador_pet
  ADD COLUMN IF NOT EXISTS tipo_pessoa text NOT NULL DEFAULT 'PF',
  ADD COLUMN IF NOT EXISTS tipo_perfil text NOT NULL DEFAULT 'servico_pf',
  ADD COLUMN IF NOT EXISTS subcategorias text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS estabelecimento_id uuid REFERENCES public.estabelecimentos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cpf text,
  ADD COLUMN IF NOT EXISTS cnpj text,
  ADD COLUMN IF NOT EXISTS razao_social text,
  ADD COLUMN IF NOT EXISTS responsavel_nome text,
  ADD COLUMN IF NOT EXISTS responsavel_cpf text,
  ADD COLUMN IF NOT EXISTS telefone text,
  ADD COLUMN IF NOT EXISTS whatsapp text,
  ADD COLUMN IF NOT EXISTS bairro text,
  ADD COLUMN IF NOT EXISTS endereco text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS raio_km numeric(6,2) DEFAULT 10,
  ADD COLUMN IF NOT EXISTS taxa_entrega numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS oferece_taxi_dog boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS taxa_taxi_dog numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS atende_domicilio boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aceita_emergencia boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating numeric(3,2) NOT NULL DEFAULT 5.0,
  ADD COLUMN IF NOT EXISTS total_avaliacoes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS is_teste boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS crmv_numero text,
  ADD COLUMN IF NOT EXISTS crmv_uf text,
  ADD COLUMN IF NOT EXISTS crmv_pj_numero text,
  ADD COLUMN IF NOT EXISTS crmv_rt_numero text,
  ADD COLUMN IF NOT EXISTS crmv_status text NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN IF NOT EXISTS crmv_doc_url text,
  ADD COLUMN IF NOT EXISTS crmv_selfie_url text,
  ADD COLUMN IF NOT EXISTS crmv_motivo_rejeicao text,
  ADD COLUMN IF NOT EXISTS crmv_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS crmv_reviewed_by uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'prestador_pet_crmv_status_check'
      AND conrelid = 'public.prestador_pet'::regclass
  ) THEN
    ALTER TABLE public.prestador_pet
      ADD CONSTRAINT prestador_pet_crmv_status_check
      CHECK (crmv_status IN ('not_applicable', 'pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'prestador_pet_tipo_pessoa_check'
      AND conrelid = 'public.prestador_pet'::regclass
  ) THEN
    ALTER TABLE public.prestador_pet
      ADD CONSTRAINT prestador_pet_tipo_pessoa_check
      CHECK (tipo_pessoa IN ('PF', 'PJ'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'prestador_pet_tipo_perfil_check'
      AND conrelid = 'public.prestador_pet'::regclass
  ) THEN
    ALTER TABLE public.prestador_pet
      ADD CONSTRAINT prestador_pet_tipo_perfil_check
      CHECK (tipo_perfil IN ('servico_pf', 'petshop_pj', 'casa_racao_pj', 'veterinario'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_prestador_pet_user_id ON public.prestador_pet (user_id);
CREATE INDEX IF NOT EXISTS idx_prestador_pet_crmv_status ON public.prestador_pet (crmv_status);
CREATE INDEX IF NOT EXISTS idx_prestador_pet_online_ativo ON public.prestador_pet (is_online, ativo);
CREATE INDEX IF NOT EXISTS idx_prestador_pet_estabelecimento ON public.prestador_pet (estabelecimento_id);

-- Evolução de public.kyc_profiles para integração CRMV em /admin/kyc-pendentes
ALTER TABLE public.kyc_profiles
  ADD COLUMN IF NOT EXISTS crmv_numero text,
  ADD COLUMN IF NOT EXISTS crmv_uf text,
  ADD COLUMN IF NOT EXISTS crmv_doc_url text,
  ADD COLUMN IF NOT EXISTS crmv_status text;

-- -----------------------------------------------------------------------------
-- 2. Trava Fail-Closed de CRMV (Opção 2) & Visibilidade Pública
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_guard_prestador_pet_crmv()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_privileged boolean :=
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(auth.role(), '') = 'service_role'
    OR coalesce(current_setting('app.pet_crmv_admin_rpc', true), '') = 'true';
  v_offers_vet boolean := false;
BEGIN
  NEW.updated_at := now();

  v_offers_vet := (
    lower(coalesce(NEW.tipo_perfil, '')) = 'veterinario'
    OR 'veterinario' = ANY(coalesce(NEW.subcategorias, ARRAY[]::text[]))
  );

  IF NOT v_is_privileged AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    -- Usuário comum nunca pode auto-aprovar CRMV
    IF TG_OP = 'INSERT' AND NEW.crmv_status = 'approved' THEN
      RAISE EXCEPTION 'crmv_self_approval_forbidden: Aprovação de CRMV é exclusiva de administradores da UBT.'
        USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF NEW.crmv_status = 'approved' AND OLD.crmv_status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'crmv_self_approval_forbidden: Aprovação de CRMV é exclusiva de administradores da UBT.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.crmv_reviewed_at IS DISTINCT FROM OLD.crmv_reviewed_at
         OR NEW.crmv_reviewed_by IS DISTINCT FROM OLD.crmv_reviewed_by THEN
        RAISE EXCEPTION 'crmv_self_approval_forbidden: Campos de revisão CRMV são exclusivos de administradores.'
          USING ERRCODE = '42501';
      END IF;
      -- Se alterou número/UF/documento de CRMV já aprovado, volta para pending para nova validação
      IF OLD.crmv_status = 'approved' AND (
           NEW.crmv_numero IS DISTINCT FROM OLD.crmv_numero
           OR NEW.crmv_uf IS DISTINCT FROM OLD.crmv_uf
           OR NEW.crmv_pj_numero IS DISTINCT FROM OLD.crmv_pj_numero
           OR NEW.crmv_rt_numero IS DISTINCT FROM OLD.crmv_rt_numero
           OR NEW.crmv_doc_url IS DISTINCT FROM OLD.crmv_doc_url
         ) THEN
        NEW.crmv_status := 'pending';
        NEW.crmv_motivo_rejeicao := NULL;
      END IF;
    END IF;

    -- Se ativou subcategoria veterinário e status ainda está not_applicable, força pending
    IF v_offers_vet AND NEW.crmv_status = 'not_applicable' THEN
      NEW.crmv_status := 'pending';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_prestador_pet_crmv ON public.prestador_pet;
CREATE TRIGGER trg_guard_prestador_pet_crmv
  BEFORE INSERT OR UPDATE ON public.prestador_pet
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_guard_prestador_pet_crmv();

CREATE OR REPLACE FUNCTION public.is_pet_provider_publicly_allowed(
  p_provider_id uuid,
  p_require_vet boolean DEFAULT false
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.prestador_pet pp
    WHERE pp.id = p_provider_id
      AND coalesce(pp.ativo, true) = true
      AND public.is_provider_account_allowed(pp.user_id)
      AND (
        NOT coalesce(p_require_vet, false)
        OR pp.crmv_status = 'approved'
      )
  );
$function$;

GRANT EXECUTE ON FUNCTION public.is_pet_provider_publicly_allowed(uuid, boolean) TO anon, authenticated;

-- Policy pública de leitura na vitrine (não-impeditiva para não-vets; bloqueio disciplinar preservado)
DROP POLICY IF EXISTS prestador_pet_select_public_active ON public.prestador_pet;
CREATE POLICY prestador_pet_select_public_active
  ON public.prestador_pet
  FOR SELECT
  TO anon, authenticated
  USING (
    coalesce(ativo, true) = true
    AND public.is_provider_account_allowed(user_id)
  );

-- -----------------------------------------------------------------------------
-- 3. Pilar 1: Carteirinha Digital do Pet (pet_perfis + pet_vacinas_historico)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pet_perfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  nome text NOT NULL,
  especie text NOT NULL DEFAULT 'cachorro',
  raca text,
  porte text NOT NULL DEFAULT 'M',
  peso_kg numeric(6,2),
  idade_anos numeric(5,1),
  sexo text DEFAULT 'nao_informado',
  castrado boolean NOT NULL DEFAULT false,
  sociavel_com_outros_pets boolean NOT NULL DEFAULT true,
  sociavel_com_pessoas boolean NOT NULL DEFAULT true,
  alergias_medicacoes text,
  observacoes_comportamento text,
  veterinario_emergencia_nome text,
  veterinario_emergencia_telefone text,
  foto_url text,
  ativo boolean NOT NULL DEFAULT true,
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pet_perfis_porte_check CHECK (porte IN ('P', 'M', 'G', 'GG'))
);

CREATE INDEX IF NOT EXISTS idx_pet_perfis_user_id ON public.pet_perfis (user_id);

ALTER TABLE public.pet_perfis ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_perfis_select_own_or_admin ON public.pet_perfis;
CREATE POLICY pet_perfis_select_own_or_admin
  ON public.pet_perfis FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_perfis_insert_own ON public.pet_perfis;
CREATE POLICY pet_perfis_insert_own
  ON public.pet_perfis FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_perfis_update_own_or_admin ON public.pet_perfis;
CREATE POLICY pet_perfis_update_own_or_admin
  ON public.pet_perfis FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_perfis_delete_own_or_admin ON public.pet_perfis;
CREATE POLICY pet_perfis_delete_own_or_admin
  ON public.pet_perfis FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

CREATE TABLE IF NOT EXISTS public.pet_vacinas_historico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id uuid NOT NULL REFERENCES public.pet_perfis(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  nome_vacina text NOT NULL,
  data_aplicacao date NOT NULL,
  proxima_dose date,
  clinica_ou_vet text,
  lote text,
  comprovante_url text,
  observacoes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pet_vacinas_pet_id ON public.pet_vacinas_historico (pet_id);
CREATE INDEX IF NOT EXISTS idx_pet_vacinas_user_id ON public.pet_vacinas_historico (user_id);

ALTER TABLE public.pet_vacinas_historico ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_vacinas_select_own_or_admin ON public.pet_vacinas_historico;
CREATE POLICY pet_vacinas_select_own_or_admin
  ON public.pet_vacinas_historico FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_vacinas_insert_own ON public.pet_vacinas_historico;
CREATE POLICY pet_vacinas_insert_own
  ON public.pet_vacinas_historico FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_vacinas_update_own_or_admin ON public.pet_vacinas_historico;
CREATE POLICY pet_vacinas_update_own_or_admin
  ON public.pet_vacinas_historico FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_vacinas_delete_own_or_admin ON public.pet_vacinas_historico;
CREATE POLICY pet_vacinas_delete_own_or_admin
  ON public.pet_vacinas_historico FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 4. Pilar 2: Casas de Ração / Pet Shops (pet_catalogo_itens + pet_pedidos)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pet_catalogo_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_pet_id uuid NOT NULL REFERENCES public.prestador_pet(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  estabelecimento_id uuid REFERENCES public.estabelecimentos(id) ON DELETE SET NULL,
  nome text NOT NULL,
  categoria text NOT NULL DEFAULT 'Ração',
  especie_alvo text NOT NULL DEFAULT 'Cães',
  marca text,
  peso_volume text,
  descricao text,
  preco_bruto numeric(10,2) NOT NULL DEFAULT 0,
  preco_promocional numeric(10,2),
  em_promocao boolean NOT NULL DEFAULT false,
  estoque integer NOT NULL DEFAULT 10,
  foto_url text,
  ativo boolean NOT NULL DEFAULT true,
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pet_catalogo_prestador ON public.pet_catalogo_itens (prestador_pet_id, ativo);
CREATE INDEX IF NOT EXISTS idx_pet_catalogo_user ON public.pet_catalogo_itens (user_id);

ALTER TABLE public.pet_catalogo_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_catalogo_select_public ON public.pet_catalogo_itens;
CREATE POLICY pet_catalogo_select_public
  ON public.pet_catalogo_itens FOR SELECT TO anon, authenticated
  USING (
    (ativo = true AND public.is_provider_account_allowed(user_id))
    OR user_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS pet_catalogo_insert_own ON public.pet_catalogo_itens;
CREATE POLICY pet_catalogo_insert_own
  ON public.pet_catalogo_itens FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_catalogo_update_own ON public.pet_catalogo_itens;
CREATE POLICY pet_catalogo_update_own
  ON public.pet_catalogo_itens FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_catalogo_delete_own ON public.pet_catalogo_itens;
CREATE POLICY pet_catalogo_delete_own
  ON public.pet_catalogo_itens FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

CREATE TABLE IF NOT EXISTS public.pet_pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tomador_id uuid NOT NULL,
  prestador_id uuid NOT NULL,
  prestador_pet_id uuid REFERENCES public.prestador_pet(id) ON DELETE SET NULL,
  estabelecimento_id uuid REFERENCES public.estabelecimentos(id) ON DELETE SET NULL,
  itens jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal_produtos numeric(10,2) NOT NULL DEFAULT 0,
  taxa_entrega numeric(10,2) NOT NULL DEFAULT 0,
  valor_total numeric(10,2) NOT NULL DEFAULT 0,
  taxa_ubt_pct_aplicada numeric(6,2),
  taxa_ubt_valor numeric(10,2),
  modalidade_entrega text NOT NULL DEFAULT 'entrega',
  endereco_entrega text,
  bairro_entrega text,
  latitude double precision,
  longitude double precision,
  observacoes text,
  status text NOT NULL DEFAULT 'aguardando_pagamento',
  payment_status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  checkin_pin text,
  pin_attempts integer NOT NULL DEFAULT 0,
  pin_locked boolean NOT NULL DEFAULT false,
  pin_verified_at timestamptz,
  repasse_liberado boolean NOT NULL DEFAULT false,
  repasse_liberado_em timestamptz,
  nfse_emissao_id uuid,
  nfse_dispatch_status text,
  fotos_acompanhamento_urls text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pet_pedidos_tomador ON public.pet_pedidos (tomador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_pedidos_prestador ON public.pet_pedidos (prestador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_pedidos_escrow ON public.pet_pedidos (payment_status, repasse_liberado);

ALTER TABLE public.pet_pedidos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_pedidos_select_party_or_admin ON public.pet_pedidos;
CREATE POLICY pet_pedidos_select_party_or_admin
  ON public.pet_pedidos FOR SELECT TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_pedidos_insert_tomador ON public.pet_pedidos;
CREATE POLICY pet_pedidos_insert_tomador
  ON public.pet_pedidos FOR INSERT TO authenticated
  WITH CHECK (tomador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_pedidos_update_party_or_admin ON public.pet_pedidos;
CREATE POLICY pet_pedidos_update_party_or_admin
  ON public.pet_pedidos FOR UPDATE TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 5. Pilares 3 & 4: Serviços & Veterinários (pet_servicos_catalogo + pet_agendamentos)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pet_servicos_catalogo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_pet_id uuid NOT NULL REFERENCES public.prestador_pet(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  subcategoria text NOT NULL DEFAULT 'banho_tosa',
  nome text NOT NULL,
  descricao text,
  duracao_minutos integer NOT NULL DEFAULT 60,
  preco_porte_p numeric(10,2) NOT NULL DEFAULT 0,
  preco_porte_m numeric(10,2) NOT NULL DEFAULT 0,
  preco_porte_g numeric(10,2) NOT NULL DEFAULT 0,
  preco_porte_gg numeric(10,2) NOT NULL DEFAULT 0,
  adicionais jsonb NOT NULL DEFAULT '[]'::jsonb,
  atende_domicilio boolean NOT NULL DEFAULT false,
  atende_unidade boolean NOT NULL DEFAULT true,
  exige_vacinas_em_dia boolean NOT NULL DEFAULT true,
  ativo boolean NOT NULL DEFAULT true,
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pet_servicos_prestador ON public.pet_servicos_catalogo (prestador_pet_id, ativo);
CREATE INDEX IF NOT EXISTS idx_pet_servicos_subcat ON public.pet_servicos_catalogo (subcategoria, ativo);

ALTER TABLE public.pet_servicos_catalogo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_servicos_select_public ON public.pet_servicos_catalogo;
CREATE POLICY pet_servicos_select_public
  ON public.pet_servicos_catalogo FOR SELECT TO anon, authenticated
  USING (
    (
      ativo = true
      AND public.is_pet_provider_publicly_allowed(
        prestador_pet_id,
        lower(coalesce(subcategoria, '')) = 'veterinario'
      )
    )
    OR user_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS pet_servicos_insert_own ON public.pet_servicos_catalogo;
CREATE POLICY pet_servicos_insert_own
  ON public.pet_servicos_catalogo FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_servicos_update_own ON public.pet_servicos_catalogo;
CREATE POLICY pet_servicos_update_own
  ON public.pet_servicos_catalogo FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_servicos_delete_own ON public.pet_servicos_catalogo;
CREATE POLICY pet_servicos_delete_own
  ON public.pet_servicos_catalogo FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

CREATE TABLE IF NOT EXISTS public.pet_agendamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tomador_id uuid NOT NULL,
  prestador_id uuid NOT NULL,
  prestador_pet_id uuid NOT NULL REFERENCES public.prestador_pet(id) ON DELETE CASCADE,
  servico_id uuid REFERENCES public.pet_servicos_catalogo(id) ON DELETE SET NULL,
  subcategoria text NOT NULL DEFAULT 'banho_tosa',
  servico_nome text NOT NULL,
  pet_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  pets_resumo jsonb NOT NULL DEFAULT '[]'::jsonb,
  adicionais_selecionados jsonb NOT NULL DEFAULT '[]'::jsonb,
  data_agendamento date NOT NULL,
  hora_agendamento text NOT NULL,
  data_checkout date,
  modalidade_atendimento text NOT NULL DEFAULT 'unidade',
  usa_taxi_dog boolean NOT NULL DEFAULT false,
  endereco_atendimento text,
  latitude double precision,
  longitude double precision,
  vacinas_confirmadas boolean NOT NULL DEFAULT true,
  observacoes text,
  valor_servico numeric(10,2) NOT NULL DEFAULT 0,
  valor_adicionais numeric(10,2) NOT NULL DEFAULT 0,
  valor_taxi_dog numeric(10,2) NOT NULL DEFAULT 0,
  valor_total numeric(10,2) NOT NULL DEFAULT 0,
  taxa_ubt_pct_aplicada numeric(6,2),
  taxa_ubt_valor numeric(10,2),
  status text NOT NULL DEFAULT 'aguardando_pagamento',
  payment_status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  checkin_pin text,
  pin_attempts integer NOT NULL DEFAULT 0,
  pin_locked boolean NOT NULL DEFAULT false,
  pin_verified_at timestamptz,
  checkin_at timestamptz,
  completed_at timestamptz,
  repasse_liberado boolean NOT NULL DEFAULT false,
  repasse_liberado_em timestamptz,
  nfse_emissao_id uuid,
  nfse_dispatch_status text,
  fotos_acompanhamento_urls text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pet_agendamentos_tomador ON public.pet_agendamentos (tomador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_agendamentos_prestador ON public.pet_agendamentos (prestador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_agendamentos_escrow ON public.pet_agendamentos (payment_status, repasse_liberado);

ALTER TABLE public.pet_agendamentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_agendamentos_select_party_or_admin ON public.pet_agendamentos;
CREATE POLICY pet_agendamentos_select_party_or_admin
  ON public.pet_agendamentos FOR SELECT TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_agendamentos_insert_tomador ON public.pet_agendamentos;
CREATE POLICY pet_agendamentos_insert_tomador
  ON public.pet_agendamentos FOR INSERT TO authenticated
  WITH CHECK (tomador_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_agendamentos_update_party_or_admin ON public.pet_agendamentos;
CREATE POLICY pet_agendamentos_update_party_or_admin
  ON public.pet_agendamentos FOR UPDATE TO authenticated
  USING (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin())
  WITH CHECK (tomador_id = auth.uid() OR prestador_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 6. Pilar 5: Comunidade Gratuita (Adoção Responsável & Pet Perdido/Encontrado)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pet_comunidade_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tipo text NOT NULL,
  titulo text NOT NULL,
  descricao text NOT NULL,
  especie text NOT NULL DEFAULT 'cachorro',
  porte text DEFAULT 'M',
  bairro_ou_praia text NOT NULL,
  latitude double precision,
  longitude double precision,
  foto_url text,
  whatsapp_contato text NOT NULL,
  nome_contato text,
  is_ong_ou_protetor boolean NOT NULL DEFAULT false,
  nome_ong text,
  status text NOT NULL DEFAULT 'ativo',
  denuncias_count integer NOT NULL DEFAULT 0,
  motivo_ocultacao_admin text,
  is_teste boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pet_comunidade_posts_tipo_check CHECK (tipo IN ('adocao', 'perdido', 'encontrado', 'campanha')),
  CONSTRAINT pet_comunidade_posts_status_check CHECK (status IN ('ativo', 'resolvido', 'oculto_admin'))
);

CREATE INDEX IF NOT EXISTS idx_pet_comunidade_tipo_status ON public.pet_comunidade_posts (tipo, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_comunidade_user ON public.pet_comunidade_posts (user_id);

ALTER TABLE public.pet_comunidade_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pet_comunidade_select_public ON public.pet_comunidade_posts;
CREATE POLICY pet_comunidade_select_public
  ON public.pet_comunidade_posts FOR SELECT TO anon, authenticated
  USING (status IN ('ativo', 'resolvido') OR user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_comunidade_insert_auth ON public.pet_comunidade_posts;
CREATE POLICY pet_comunidade_insert_auth
  ON public.pet_comunidade_posts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_comunidade_update_own_or_admin ON public.pet_comunidade_posts;
CREATE POLICY pet_comunidade_update_own_or_admin
  ON public.pet_comunidade_posts FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS pet_comunidade_delete_own_or_admin ON public.pet_comunidade_posts;
CREATE POLICY pet_comunidade_delete_own_or_admin
  ON public.pet_comunidade_posts FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 7. Gerador de PIN + Trava Veterinário CRMV no Agendamento + Triggers Anti-Bypass
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_pet_pin()
RETURNS text
LANGUAGE plpgsql
VOLATILE
AS $function$
DECLARE
  v_num integer;
BEGIN
  v_num := 1000 + floor(random() * 9000)::integer;
  RETURN lpad(v_num::text, 4, '0');
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_fn_pet_pedido_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.checkin_pin IS NULL OR length(trim(NEW.checkin_pin)) <> 4 THEN
    NEW.checkin_pin := public.generate_pet_pin();
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pet_pedido_before_insert ON public.pet_pedidos;
CREATE TRIGGER trg_pet_pedido_before_insert
  BEFORE INSERT ON public.pet_pedidos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_pet_pedido_before_insert();

CREATE OR REPLACE FUNCTION public.guard_pet_agendamento_vet_crmv()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_vet boolean := lower(coalesce(NEW.subcategoria, '')) = 'veterinario';
  v_allowed boolean := false;
BEGIN
  IF NEW.checkin_pin IS NULL OR length(trim(NEW.checkin_pin)) <> 4 THEN
    NEW.checkin_pin := public.generate_pet_pin();
  END IF;

  v_allowed := public.is_pet_provider_publicly_allowed(NEW.prestador_pet_id, v_is_vet);
  IF NOT v_allowed AND NOT public.is_admin() THEN
    IF v_is_vet THEN
      RAISE EXCEPTION 'crmv_not_approved: Este profissional veterinário ainda aguarda validação do CRMV pela UBT.'
        USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'provider_unavailable: Este prestador Pet não está disponível para novos agendamentos.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_pet_agendamento_vet_crmv ON public.pet_agendamentos;
CREATE TRIGGER trg_guard_pet_agendamento_vet_crmv
  BEFORE INSERT ON public.pet_agendamentos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pet_agendamento_vet_crmv();

CREATE OR REPLACE FUNCTION public.guard_pet_pedido_escrow_pin_direct_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_rpc boolean := coalesce(current_setting('app.escrow_pin_rpc', true), '') = 'true';
  v_is_privileged boolean :=
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(auth.role(), '') = 'service_role';
BEGIN
  IF v_is_rpc OR v_is_privileged OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.repasse_liberado IS DISTINCT FROM OLD.repasse_liberado
     OR NEW.repasse_liberado_em IS DISTINCT FROM OLD.repasse_liberado_em
     OR NEW.pin_verified_at IS DISTINCT FROM OLD.pin_verified_at
     OR NEW.checkin_pin IS DISTINCT FROM OLD.checkin_pin
     OR NEW.pin_locked IS DISTINCT FROM OLD.pin_locked THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: liberação de pagamento retido exige validação do PIN na entrega via RPC.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid_held' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: pagamento retido só pode ser liberado após validação do PIN.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IN ('entregue', 'concluido', 'completed')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND OLD.payment_status = 'paid_held'
     AND coalesce(OLD.repasse_liberado, false) = false THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: conclusão da entrega exige validação do PIN de 4 dígitos via RPC.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_pet_pedido_escrow_pin ON public.pet_pedidos;
CREATE TRIGGER trg_guard_pet_pedido_escrow_pin
  BEFORE UPDATE ON public.pet_pedidos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pet_pedido_escrow_pin_direct_update();

CREATE OR REPLACE FUNCTION public.guard_pet_agendamento_escrow_pin_direct_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_rpc boolean := coalesce(current_setting('app.escrow_pin_rpc', true), '') = 'true';
  v_is_privileged boolean :=
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR coalesce(auth.role(), '') = 'service_role';
BEGIN
  IF v_is_rpc OR v_is_privileged OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.repasse_liberado IS DISTINCT FROM OLD.repasse_liberado
     OR NEW.repasse_liberado_em IS DISTINCT FROM OLD.repasse_liberado_em
     OR NEW.pin_verified_at IS DISTINCT FROM OLD.pin_verified_at
     OR NEW.checkin_pin IS DISTINCT FROM OLD.checkin_pin
     OR NEW.pin_locked IS DISTINCT FROM OLD.pin_locked THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: liberação de pagamento retido exige validação do PIN no check-in via RPC.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.payment_status = 'paid_held' AND NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: pagamento retido só pode ser liberado após validação do PIN.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IN ('in_progress', 'completed', 'concluido', 'paid')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND OLD.payment_status = 'paid_held'
     AND coalesce(OLD.repasse_liberado, false) = false THEN
    RAISE EXCEPTION 'escrow_pin_bypass_forbidden: início/conclusão de atendimento pago retido exige validação do PIN via RPC.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_pet_agendamento_escrow_pin ON public.pet_agendamentos;
CREATE TRIGGER trg_guard_pet_agendamento_escrow_pin
  BEFORE UPDATE ON public.pet_agendamentos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_pet_agendamento_escrow_pin_direct_update();

-- -----------------------------------------------------------------------------
-- 8. RPCs SECURITY DEFINER: Confirmação de PIN + Liberação de Escrow + CRMV Admin
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_pet_pedido_pin_and_release_escrow(
  p_pedido_id uuid,
  p_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ped public.pet_pedidos%ROWTYPE;
  v_clean_pin text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_attempts integer;
  v_max_attempts constant integer := 5;
  v_now timestamptz := now();
  v_is_admin boolean := coalesce(public.is_admin(), false);
  v_is_override boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

  SELECT * INTO v_ped
  FROM public.pet_pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido Pet não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (v_ped.prestador_id = v_uid OR v_is_admin) THEN
    RAISE EXCEPTION 'Somente a loja responsável ou Admin pode confirmar o PIN deste pedido.' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_ped.repasse_liberado, false) = true THEN
    RETURN (to_jsonb(v_ped) - 'checkin_pin') || jsonb_build_object(
      'ok', true,
      'already_released', true,
      'escrow_released', true
    );
  END IF;

  IF (coalesce(v_ped.pin_locked, false) OR coalesce(v_ped.pin_attempts, 0) >= v_max_attempts) AND NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'message', 'PIN bloqueado após 5 tentativas incorretas. Acione o suporte UBT para override auditado.',
      'pin_attempts', v_ped.pin_attempts,
      'attempts_remaining', 0
    );
  END IF;

  v_is_override := v_is_admin AND (v_clean_pin = '' OR v_clean_pin IS DISTINCT FROM v_ped.checkin_pin);

  IF NOT v_is_override AND v_ped.checkin_pin IS NOT NULL THEN
    IF length(v_clean_pin) <> 4 OR v_clean_pin <> v_ped.checkin_pin THEN
      UPDATE public.pet_pedidos
      SET
        pin_attempts = coalesce(pin_attempts, 0) + 1,
        pin_locked = (coalesce(pin_attempts, 0) + 1) >= v_max_attempts,
        updated_at = v_now
      WHERE id = p_pedido_id
      RETURNING pin_attempts INTO v_attempts;

      RETURN jsonb_build_object(
        'ok', false,
        'error', CASE WHEN coalesce(v_attempts, 1) >= v_max_attempts THEN 'pin_locked' ELSE 'invalid_checkin_pin' END,
        'message', CASE
          WHEN coalesce(v_attempts, 1) >= v_max_attempts
            THEN 'PIN bloqueado após 5 tentativas incorretas. Acione o suporte UBT.'
          ELSE 'Código PIN incorreto. Solicite os 4 dígitos ao cliente na entrega.'
        END,
        'pin_attempts', coalesce(v_attempts, 1),
        'attempts_remaining', GREATEST(0, v_max_attempts - coalesce(v_attempts, 1))
      );
    END IF;
  END IF;

  UPDATE public.pet_pedidos
  SET
    status = 'entregue',
    payment_status = CASE WHEN lower(coalesce(payment_status, '')) = 'paid_held' THEN 'paid' ELSE payment_status END,
    pin_verified_at = v_now,
    repasse_liberado = true,
    repasse_liberado_em = v_now,
    updated_at = v_now
  WHERE id = p_pedido_id
  RETURNING * INTO v_ped;

  UPDATE public.pagamentos_split
  SET
    provider_payout_status = 'paid',
    updated_at = v_now
  WHERE service_id = p_pedido_id::text
    AND lower(coalesce(service_type, '')) IN ('pet_pedido', 'pet_pedidos')
    AND provider_payout_status = 'pending';

  RETURN (to_jsonb(v_ped) - 'checkin_pin') || jsonb_build_object(
    'ok', true,
    'escrow_released', true,
    'admin_override', v_is_override
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_pet_pedido_pin_and_release_escrow(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_pet_agendamento_pin_and_release_escrow(
  p_agendamento_id uuid,
  p_pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ag public.pet_agendamentos%ROWTYPE;
  v_clean_pin text := regexp_replace(coalesce(p_pin, ''), '\D', '', 'g');
  v_attempts integer;
  v_max_attempts constant integer := 5;
  v_now timestamptz := now();
  v_is_admin boolean := coalesce(public.is_admin(), false);
  v_is_override boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.escrow_pin_rpc', 'true', true);

  SELECT * INTO v_ag
  FROM public.pet_agendamentos
  WHERE id = p_agendamento_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento Pet não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (v_ag.prestador_id = v_uid OR v_is_admin) THEN
    RAISE EXCEPTION 'Somente o prestador responsável ou Admin pode validar o PIN deste atendimento.' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_ag.repasse_liberado, false) = true THEN
    RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object(
      'ok', true,
      'already_released', true,
      'escrow_released', true
    );
  END IF;

  IF (coalesce(v_ag.pin_locked, false) OR coalesce(v_ag.pin_attempts, 0) >= v_max_attempts) AND NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'pin_locked',
      'message', 'PIN bloqueado após 5 tentativas incorretas. Acione o suporte UBT para override auditado.',
      'pin_attempts', v_ag.pin_attempts,
      'attempts_remaining', 0
    );
  END IF;

  v_is_override := v_is_admin AND (v_clean_pin = '' OR v_clean_pin IS DISTINCT FROM v_ag.checkin_pin);

  IF NOT v_is_override AND v_ag.checkin_pin IS NOT NULL THEN
    IF length(v_clean_pin) <> 4 OR v_clean_pin <> v_ag.checkin_pin THEN
      UPDATE public.pet_agendamentos
      SET
        pin_attempts = coalesce(pin_attempts, 0) + 1,
        pin_locked = (coalesce(pin_attempts, 0) + 1) >= v_max_attempts,
        updated_at = v_now
      WHERE id = p_agendamento_id
      RETURNING pin_attempts INTO v_attempts;

      RETURN jsonb_build_object(
        'ok', false,
        'error', CASE WHEN coalesce(v_attempts, 1) >= v_max_attempts THEN 'pin_locked' ELSE 'invalid_checkin_pin' END,
        'message', CASE
          WHEN coalesce(v_attempts, 1) >= v_max_attempts
            THEN 'PIN bloqueado após 5 tentativas incorretas. Acione o suporte UBT.'
          ELSE 'Código PIN incorreto. Solicite os 4 dígitos ao tutor no check-in.'
        END,
        'pin_attempts', coalesce(v_attempts, 1),
        'attempts_remaining', GREATEST(0, v_max_attempts - coalesce(v_attempts, 1))
      );
    END IF;
  END IF;

  UPDATE public.pet_agendamentos
  SET
    status = CASE WHEN status IN ('completed', 'concluido') THEN status ELSE 'in_progress' END,
    checkin_at = coalesce(checkin_at, v_now),
    payment_status = CASE WHEN lower(coalesce(payment_status, '')) = 'paid_held' THEN 'paid' ELSE payment_status END,
    pin_verified_at = v_now,
    repasse_liberado = true,
    repasse_liberado_em = v_now,
    updated_at = v_now
  WHERE id = p_agendamento_id
  RETURNING * INTO v_ag;

  UPDATE public.pagamentos_split
  SET
    provider_payout_status = 'paid',
    updated_at = v_now
  WHERE service_id = p_agendamento_id::text
    AND lower(coalesce(service_type, '')) IN ('pet_servico', 'pet_servicos')
    AND provider_payout_status = 'pending';

  RETURN (to_jsonb(v_ag) - 'checkin_pin') || jsonb_build_object(
    'ok', true,
    'escrow_released', true,
    'admin_override', v_is_override
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.confirm_pet_agendamento_pin_and_release_escrow(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_pet_crmv(
  p_provider_id uuid,
  p_decision text,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_decision text := lower(trim(coalesce(p_decision, '')));
  v_row public.prestador_pet%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Somente administradores podem aprovar ou rejeitar CRMV.' USING ERRCODE = '42501';
  END IF;

  IF v_clean_decision NOT IN ('approved', 'rejected', 'pending') THEN
    RAISE EXCEPTION 'Decisão inválida: use approved, rejected ou pending.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.pet_crmv_admin_rpc', 'true', true);

  UPDATE public.prestador_pet
  SET
    crmv_status = v_clean_decision,
    crmv_motivo_rejeicao = CASE WHEN v_clean_decision = 'rejected' THEN NULLIF(trim(coalesce(p_motivo, '')), '') ELSE NULL END,
    crmv_reviewed_at = now(),
    crmv_reviewed_by = v_uid,
    updated_at = now()
  WHERE id = p_provider_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prestador Pet não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.kyc_profiles
  SET
    crmv_status = v_clean_decision,
    crmv_numero = coalesce(v_row.crmv_numero, crmv_numero),
    crmv_uf = coalesce(v_row.crmv_uf, crmv_uf),
    crmv_doc_url = coalesce(v_row.crmv_doc_url, crmv_doc_url),
    updated_at = now()
  WHERE user_id = v_row.user_id;

  RETURN to_jsonb(v_row) || jsonb_build_object('ok', true);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_review_pet_crmv(uuid, text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. Storage Bucket pets-media (Idempotente)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('pets-media', 'pets-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS pets_media_public_read ON storage.objects;
CREATE POLICY pets_media_public_read
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'pets-media');

DROP POLICY IF EXISTS pets_media_auth_insert_own ON storage.objects;
CREATE POLICY pets_media_auth_insert_own
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'pets-media'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS pets_media_auth_update_own ON storage.objects;
CREATE POLICY pets_media_auth_update_own
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'pets-media'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS pets_media_auth_delete_own ON storage.objects;
CREATE POLICY pets_media_auth_delete_own
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'pets-media'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

-- -----------------------------------------------------------------------------
-- 10. Atualizar get_home_online_provider_counts(boolean) para incluir pets
--     (respeitando estritamente a Opção 2: vet puro só conta se crmv_status='approved')
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_home_online_provider_counts(p_include_test boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_is_authorized boolean := false;
  v_allow_test boolean := false;

  v_pizzas integer := 0;
  v_adegas integer := 0;
  v_diaristas integer := 0;
  v_mototaxi integer := 0;
  v_carros integer := 0;
  v_ambulantes integer := 0;
  v_coco integer := 0;
  v_arte_cultura integer := 0;
  v_barcos integer := 0;
  v_pets integer := 0;
BEGIN
  IF v_email = 'fepasantander@gmail.com' THEN
    v_is_authorized := true;
  ELSIF v_uid IS NOT NULL THEN
    BEGIN
      v_is_authorized := coalesce(public.is_admin(), false);
    EXCEPTION WHEN OTHERS THEN
      v_is_authorized := false;
    END;
  END IF;

  v_allow_test := coalesce(p_include_test, false) AND v_is_authorized;

  SELECT count(DISTINCT pp.user_id)::integer INTO v_pizzas
    FROM public.prestador_pizza pp
    LEFT JOIN public.usuarios u ON u.id = pp.user_id
   WHERE pp.online = true
     AND coalesce(pp.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR (coalesce(pp.is_teste, false) = false AND coalesce(u.is_teste, false) = false));

  SELECT count(DISTINCT pa.user_id)::integer INTO v_adegas
    FROM public.prestador_adega pa
    LEFT JOIN public.usuarios u ON u.id = pa.user_id
   WHERE pa.online = true
     AND coalesce(pa.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR (coalesce(pa.is_teste, false) = false AND coalesce(u.is_teste, false) = false));

  SELECT count(DISTINCT dp.user_id)::integer INTO v_diaristas
    FROM public.diarista_perfis dp
    LEFT JOIN public.usuarios u ON u.id = dp.user_id
   WHERE dp.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR (coalesce(dp.is_teste, false) = false AND coalesce(u.is_teste, false) = false));

  SELECT count(DISTINCT ms.prestador_id)::integer INTO v_mototaxi
    FROM public.mototaxi_sessoes ms
    INNER JOIN public.prestador_mototaxi pm ON pm.user_id = ms.prestador_id
    LEFT JOIN public.usuarios u ON u.id = ms.prestador_id
   WHERE ms.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  SELECT count(DISTINCT cs.prestador_id)::integer INTO v_carros
    FROM public.carro_sessoes cs
    INNER JOIN public.prestador_carro pc ON pc.user_id = cs.prestador_id
    LEFT JOIN public.usuarios u ON u.id = cs.prestador_id
   WHERE cs.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  SELECT count(DISTINCT s.prestador_id)::integer INTO v_ambulantes
    FROM public.ambulante_sessions s
    INNER JOIN public.prestador_ambulante pa ON pa.user_id = s.prestador_id
    LEFT JOIN public.usuarios u ON u.id = s.prestador_id
   WHERE s.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  SELECT count(*)::integer INTO v_coco
    FROM public.coco_caminhoes c
    LEFT JOIN public.usuarios u ON u.id = c.prestador_id
   WHERE c.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  SELECT count(DISTINCT ao.id)::integer INTO v_arte_cultura
    FROM public.arte_cultura_organizacoes ao
    LEFT JOIN public.usuarios u ON u.id = ao.user_id
   WHERE coalesce(ao.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR coalesce(u.is_teste, false) = false);

  SELECT count(DISTINCT b.id)::integer INTO v_barcos
    FROM public.barco_embarcacoes b
    LEFT JOIN public.usuarios u ON u.id = b.prestador_id
   WHERE b.is_online = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (v_allow_test OR (coalesce(b.is_teste, false) = false AND coalesce(u.is_teste, false) = false));

  -- 10. Pets: prestador_pet online + ativo (Opção 2: veterinário exclusivo só conta com crmv_status='approved')
  SELECT count(DISTINCT pp.id)::integer INTO v_pets
    FROM public.prestador_pet pp
    LEFT JOIN public.usuarios u ON u.id = pp.user_id
   WHERE pp.is_online = true
     AND coalesce(pp.ativo, true) = true
     AND lower(coalesce(u.status, 'active')) NOT IN ('blocked', 'banned', 'suspended', 'inactive')
     AND (
       lower(coalesce(pp.tipo_perfil, '')) <> 'veterinario'
       OR pp.crmv_status = 'approved'
     )
     AND (v_allow_test OR (coalesce(pp.is_teste, false) = false AND coalesce(u.is_teste, false) = false));

  RETURN jsonb_build_object(
    'pizzas', coalesce(v_pizzas, 0),
    'adegas', coalesce(v_adegas, 0),
    'diaristas', coalesce(v_diaristas, 0),
    'mototaxi', coalesce(v_mototaxi, 0),
    'carros', coalesce(v_carros, 0),
    'ambulantes', coalesce(v_ambulantes, 0),
    'coco', coalesce(v_coco, 0),
    'arte_cultura', coalesce(v_arte_cultura, 0),
    'barcos', coalesce(v_barcos, 0),
    'pets', coalesce(v_pets, 0)
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
