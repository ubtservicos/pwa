-- v1.49.0: Catalogo dinamico de Materiais e Coletas da Coleta Seletiva (Coco & Cia)
-- Idempotente: cria public.coco_opcoes_coleta, RLS, coluna opcional embalagem em coco_pontos
-- e popula exclusivamente os 4 grupos canonicos atuais com ON CONFLICT (grupo, codigo) DO NOTHING.

CREATE TABLE IF NOT EXISTS public.coco_opcoes_coleta (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo text NOT NULL CHECK (grupo IN ('material', 'quantidade', 'local_coleta', 'embalagem')),
  codigo text NOT NULL,
  label text NOT NULL,
  descricao text,
  icone text,
  ordem integer NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coco_opcoes_coleta_grupo_codigo_key UNIQUE (grupo, codigo)
);

CREATE INDEX IF NOT EXISTS idx_coco_opcoes_coleta_grupo_ativo_ordem
  ON public.coco_opcoes_coleta (grupo, ativo, ordem);

CREATE OR REPLACE FUNCTION public.set_coco_opcoes_coleta_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_coco_opcoes_coleta_updated_at ON public.coco_opcoes_coleta;
CREATE TRIGGER trg_coco_opcoes_coleta_updated_at
  BEFORE UPDATE ON public.coco_opcoes_coleta
  FOR EACH ROW
  EXECUTE FUNCTION public.set_coco_opcoes_coleta_updated_at();

-- Coluna opcional para persistir tipo(s) de embalagem mesmo quando o morador tambem anexa foto
ALTER TABLE public.coco_pontos
  ADD COLUMN IF NOT EXISTS embalagem text;

ALTER TABLE public.coco_opcoes_coleta ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS coco_opcoes_coleta_select_public ON public.coco_opcoes_coleta;
CREATE POLICY coco_opcoes_coleta_select_public
  ON public.coco_opcoes_coleta
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS coco_opcoes_coleta_manage_operacional ON public.coco_opcoes_coleta;
CREATE POLICY coco_opcoes_coleta_manage_operacional
  ON public.coco_opcoes_coleta
  FOR ALL
  TO authenticated
  USING (public.is_admin() OR public.is_coco_operacional())
  WITH CHECK (public.is_admin() OR public.is_coco_operacional());

GRANT SELECT ON TABLE public.coco_opcoes_coleta TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.coco_opcoes_coleta TO authenticated;

-- Carga inicial idempotente dos 4 grupos canonicos do Wizard Coco & Cia
INSERT INTO public.coco_opcoes_coleta (grupo, codigo, label, descricao, icone, ordem, ativo)
VALUES
  -- 1. Tipos de materiais
  ('material', 'plastico', 'Plástico', 'Garrafas PET, potes e embalagens limpas', '♻️', 10, true),
  ('material', 'vidro', 'Vidro', 'Garrafas e potes de vidro embalados com cuidado', '🫙', 20, true),
  ('material', 'papelao', 'Papel / Papelão', 'Caixas desmontadas, jornais e papéis secos', '📦', 30, true),
  ('material', 'latinhas', 'Metal / Latinhas', 'Latas de alumínio, aço e metais limpos', '🥫', 40, true),
  ('material', 'oleo', 'Óleo de Cozinha', 'Óleo usado em garrafa PET bem fechada', '🛢️', 50, true),
  ('material', 'coco', 'Casca de Côco', 'Cascas de côco verde separadas', '🥥', 60, true),
  ('material', 'eletronico', 'Eletrônico', 'Cabos, celulares, pilhas e pequenos eletrônicos', '📱', 70, true),
  ('material', 'misto', 'Misto / Recicláveis', 'Recicláveis variados separados e secos', '🗑️', 80, true),

  -- 2. Tipos de Quantidade
  ('quantidade', '1 a 2 sacolas (pequeno)', '1 a 2 sacolas', 'Pequeno', NULL, 10, true),
  ('quantidade', '3 a 5 sacolas (médio)', '3 a 5 sacolas', 'Médio', NULL, 20, true),
  ('quantidade', 'Volume grande (+5 sacolas)', 'Grande volume', '+5 sacolas', NULL, 30, true),
  ('quantidade', 'Caixas / Fardos fechados', 'Caixas / Fardos', 'Comércio', NULL, 40, true),

  -- 3. Local de coleta
  ('local_coleta', 'Na calçada / frente de casa', 'Na calçada / frente de casa', 'Acesso livre', NULL, 10, true),
  ('local_coleta', 'No portão / garagem', 'No portão / garagem', 'Chamar no portão', NULL, 20, true),
  ('local_coleta', 'Portaria / condomínio', 'Portaria / condomínio', 'Identificado', NULL, 30, true),
  ('local_coleta', 'Comércio / estabelecimento', 'Comércio / estabelecimento', 'Ponto comercial', NULL, 40, true),
  ('local_coleta', 'Quiosque / ponto de praia', 'Quiosque / ponto de praia', 'Orla marítima', NULL, 50, true),
  ('local_coleta', 'Outro local', 'Outro local', 'Informe abaixo', NULL, 60, true),

  -- 4. Tipos de embalagem
  ('embalagem', 'preset_saco_verde', 'Saco Verde', 'Saco reciclável verde', '🟢', 10, true),
  ('embalagem', 'preset_caixa_papelao', 'Caixa Papelão', 'Caixa de papelão fechada ou aberta', '📦', 20, true),
  ('embalagem', 'preset_caixote_plastico', 'Caixote Plástico', 'Caixa ou caixote plástico', '🗑️', 30, true),
  ('embalagem', 'preset_sacola_comum', 'Sacola Comum', 'Sacola de supermercado ou saco comum', '🛍️', 40, true)
ON CONFLICT (grupo, codigo) DO NOTHING;

NOTIFY pgrst, 'reload schema';
