-- v1.20.0: Login real por Biometria (Digital / Face ID) no PWA via WebAuthn / Passkeys
-- Idempotente para Homologação (xqujubbqcfqxkfczbidq) e Produção (bfqidoduceusbqlnrsol)

CREATE TABLE IF NOT EXISTS public.user_webauthn_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[],
  device_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_user_webauthn_credentials_user_id
  ON public.user_webauthn_credentials (user_id);

ALTER TABLE public.user_webauthn_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own webauthn credentials" ON public.user_webauthn_credentials;
CREATE POLICY "Users can view own webauthn credentials"
  ON public.user_webauthn_credentials
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own webauthn credentials" ON public.user_webauthn_credentials;
CREATE POLICY "Users can delete own webauthn credentials"
  ON public.user_webauthn_credentials
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_webauthn_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge text NOT NULL UNIQUE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('register', 'login')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_webauthn_challenges_expires_at
  ON public.user_webauthn_challenges (expires_at);

CREATE INDEX IF NOT EXISTS idx_user_webauthn_challenges_user_id
  ON public.user_webauthn_challenges (user_id);

ALTER TABLE public.user_webauthn_challenges ENABLE ROW LEVEL SECURITY;

-- Nenhuma policy pública em user_webauthn_challenges: acesso estritamente via service_role (Edge Function).
REVOKE ALL ON TABLE public.user_webauthn_challenges FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
