-- ============================================================================
-- v1.46.0 — Feedback de Usuários com Print Automático + Preferências de Alerta
--           Sensorial do Prestador (usuarios.notification_prefs)
-- 100% DDL pura e idempotente (ZERO seeds / ZERO dados fictícios)
-- ============================================================================

-- 1. Tabela public.user_feedbacks
CREATE TABLE IF NOT EXISTS public.user_feedbacks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name text,
  user_email text,
  user_role_mode text NOT NULL DEFAULT 'comprar'
    CHECK (user_role_mode IN ('comprar', 'vender', 'admin', 'anon')),
  tipo text NOT NULL
    CHECK (tipo IN ('erro', 'sugestao', 'duvida')),
  status text NOT NULL DEFAULT 'novo'
    CHECK (status IN ('novo', 'em_analise', 'resolvido', 'descartado')),
  mensagem text NOT NULL,
  inferred_action text NOT NULL,
  route_path text NOT NULL,
  vertical text,
  screenshot_path text,
  technical_context jsonb NOT NULL DEFAULT '{}'::jsonb,
  admin_notes text,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_feedbacks_status_created_at
  ON public.user_feedbacks (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_feedbacks_tipo_created_at
  ON public.user_feedbacks (tipo, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_feedbacks_user_id_created_at
  ON public.user_feedbacks (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_user_feedbacks_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_feedbacks_updated_at ON public.user_feedbacks;
CREATE TRIGGER trg_user_feedbacks_updated_at
  BEFORE UPDATE ON public.user_feedbacks
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_user_feedbacks_updated_at();

ALTER TABLE public.user_feedbacks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_feedbacks_insert_own" ON public.user_feedbacks;
CREATE POLICY "user_feedbacks_insert_own"
  ON public.user_feedbacks
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_feedbacks_select_own" ON public.user_feedbacks;
CREATE POLICY "user_feedbacks_select_own"
  ON public.user_feedbacks
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_feedbacks_admin_select_all" ON public.user_feedbacks;
CREATE POLICY "user_feedbacks_admin_select_all"
  ON public.user_feedbacks
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "user_feedbacks_admin_update_all" ON public.user_feedbacks;
CREATE POLICY "user_feedbacks_admin_update_all"
  ON public.user_feedbacks
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Storage Bucket privado: feedback-screenshots (<= 3 MB, jpeg/png/webp)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'feedback-screenshots',
  'feedback-screenshots',
  false,
  3145728,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "feedback_screenshots_insert_own_prefix" ON storage.objects;
CREATE POLICY "feedback_screenshots_insert_own_prefix"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'feedback-screenshots'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "feedback_screenshots_select_own_prefix" ON storage.objects;
CREATE POLICY "feedback_screenshots_select_own_prefix"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'feedback-screenshots'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "feedback_screenshots_admin_select_all" ON storage.objects;
CREATE POLICY "feedback_screenshots_admin_select_all"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'feedback-screenshots'
    AND public.is_admin()
  );

-- 3. Preferências de alerta sensorial do Prestador/Vendedor em public.usuarios
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb
  NOT NULL
  DEFAULT '{"sound": true, "visual": true, "vibration": true}'::jsonb;

NOTIFY pgrst, 'reload schema';
