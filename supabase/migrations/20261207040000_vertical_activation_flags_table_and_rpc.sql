-- =============================================================================
-- Migration: 20261207040000_vertical_activation_flags_table_and_rpc.sql
-- Feature: Toggle de Ativacao/Desativacao de Categorias no Admin (v1.35.0)
-- 100% Idempotente para Homologacao (xqujubbqcfqxkfczbidq) e Producao (bfqidoduceusbqlnrsol)
-- =============================================================================

-- 1. Tabela publica controlada de feature flags das verticais
CREATE TABLE IF NOT EXISTS public.vertical_feature_flags (
  vertical_key text PRIMARY KEY,
  label text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.vertical_feature_flags IS
  'Fonte unica de verdade da disponibilidade publica (Ativa vs Em breve) de cada categoria da UBT Servicos.';

-- 2. Seed idempotente refletindo o estado real atual (8 ativas, 4 Em breve)
INSERT INTO public.vertical_feature_flags (vertical_key, label, is_active)
VALUES
  ('adegas', 'Adegas', true),
  ('ambulantes', 'Ambulantes', true),
  ('arte_cultura', 'Arte & Cultura', true),
  ('carros', 'Carros', true),
  ('coco_cia', 'Côco & Cia', true),
  ('diaristas', 'Diaristas', true),
  ('mototaxi', 'Mototaxi', true),
  ('pizzas', 'Pizzas', true),
  ('beleza', 'Beleza', false),
  ('casa_reparos', 'Casa & Reparos', false),
  ('esportes_bem_estar', 'Esportes & Bem-estar', false),
  ('pets', 'Pets', false)
ON CONFLICT (vertical_key) DO NOTHING;

-- 3. RLS estrita: SELECT publico seguro; escrita direta apenas para admin
ALTER TABLE public.vertical_feature_flags ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.vertical_feature_flags TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.vertical_feature_flags FROM anon;

DROP POLICY IF EXISTS "vertical_feature_flags_public_read" ON public.vertical_feature_flags;
CREATE POLICY "vertical_feature_flags_public_read"
  ON public.vertical_feature_flags
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "vertical_feature_flags_admin_insert" ON public.vertical_feature_flags;
CREATE POLICY "vertical_feature_flags_admin_insert"
  ON public.vertical_feature_flags
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
  );

DROP POLICY IF EXISTS "vertical_feature_flags_admin_update" ON public.vertical_feature_flags;
CREATE POLICY "vertical_feature_flags_admin_update"
  ON public.vertical_feature_flags
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
  )
  WITH CHECK (
    public.is_admin()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
  );

DROP POLICY IF EXISTS "vertical_feature_flags_admin_delete" ON public.vertical_feature_flags;
CREATE POLICY "vertical_feature_flags_admin_delete"
  ON public.vertical_feature_flags
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'fepasantander@gmail.com'
  );

-- 4. RPC SECURITY DEFINER para alternar ativacao/desativacao de categoria no Admin
CREATE OR REPLACE FUNCTION public.admin_set_vertical_active_status(
  p_vertical_key text,
  p_is_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_uid uuid;
  v_auth_uid_valid uuid;
  v_normalized_key text;
  v_row public.vertical_feature_flags%ROWTYPE;
BEGIN
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_uid := auth.uid();

  IF v_email = '' AND v_uid IS NOT NULL THEN
    SELECT lower(email) INTO v_email
    FROM auth.users
    WHERE id = v_uid
    LIMIT 1;
  END IF;

  IF NOT (public.is_admin() OR v_email = 'fepasantander@gmail.com') THEN
    RAISE EXCEPTION 'permission_denied: somente Super Admin pode alterar o status da categoria'
      USING ERRCODE = '42501';
  END IF;

  IF p_is_active IS NULL THEN
    RAISE EXCEPTION 'invalid_argument: p_is_active nao pode ser nulo'
      USING ERRCODE = '22023';
  END IF;

  v_normalized_key := lower(trim(coalesce(p_vertical_key, '')));
  v_normalized_key := CASE v_normalized_key
    WHEN 'coleta_seletiva' THEN 'coco_cia'
    WHEN 'coleta-seletiva' THEN 'coco_cia'
    WHEN 'coco' THEN 'coco_cia'
    WHEN 'cocoecia' THEN 'coco_cia'
    WHEN 'mototaxistas' THEN 'mototaxi'
    WHEN 'arte-cultura' THEN 'arte_cultura'
    WHEN 'casa-reparos' THEN 'casa_reparos'
    WHEN 'esportes-bem-estar' THEN 'esportes_bem_estar'
    WHEN 'carro' THEN 'carros'
    WHEN 'ambulante' THEN 'ambulantes'
    WHEN 'diarista' THEN 'diaristas'
    WHEN 'adega' THEN 'adegas'
    WHEN 'pizza' THEN 'pizzas'
    WHEN 'pet' THEN 'pets'
    ELSE v_normalized_key
  END;

  IF v_uid IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid) THEN
    v_auth_uid_valid := v_uid;
  ELSE
    v_auth_uid_valid := NULL;
  END IF;

  UPDATE public.vertical_feature_flags
  SET
    is_active = p_is_active,
    updated_at = now(),
    updated_by = v_auth_uid_valid
  WHERE vertical_key = v_normalized_key
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'vertical_not_found: categoria "%" nao cadastrada em vertical_feature_flags', coalesce(p_vertical_key, '')
      USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'vertical_key', v_row.vertical_key,
    'label', v_row.label,
    'is_active', v_row.is_active,
    'updated_at', v_row.updated_at,
    'updated_by', v_row.updated_by
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_vertical_active_status(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_vertical_active_status(text, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_set_vertical_active_status(text, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
