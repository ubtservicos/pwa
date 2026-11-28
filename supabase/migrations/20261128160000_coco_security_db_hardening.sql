-- =============================================================================
-- Migration: 20261128160000_coco_security_db_hardening.sql
-- Fase 1 de 2 da Blindagem e Reforma da Vertical "Côco & Cia" (v1.12.0)
--
-- 1. Versionamento idempotente de coco_pontos e coco_colaboradores
-- 2. Publicação de coco_pontos e coco_caminhoes no supabase_realtime
-- 3. Remoção de is_coco_admin() (user_metadata) e criação das funções canônicas
--    is_coco_alta_gestao() e is_coco_operacional()
-- 4. Fechamento completo de RLS em todas as tabelas coco_* + Storage entidades
--    + criação do bucket privado coco-pontos
-- 5. Blindagem anti-escalação + auditoria em gerenciar_vinculo_colaborador_coco
--    e nova RPC resolve_padrinho_by_vanity_slug(p_slug)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. VERSIONAMENTO IDEMPOTENTE DO SCHEMA (coco_pontos & coco_colaboradores)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coco_pontos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tomador_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  lat numeric,
  lng numeric,
  address text,
  material text,
  foto_url text,
  status text NOT NULL DEFAULT 'aguardando'
    CHECK (status IN ('aguardando', 'confirmado', 'coletado', 'recusado')),
  caminhao_id uuid REFERENCES public.coco_caminhoes(id) ON DELETE SET NULL,
  horario_previsto text,
  created_at timestamptz NOT NULL DEFAULT now(),
  coletado_at timestamptz,
  quantidade_estimada text,
  local_armazenamento text,
  coletado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  coletado_por_nome text
);

CREATE TABLE IF NOT EXISTS public.coco_colaboradores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text,
  telefone text,
  veiculo text,
  bairro_atuacao text,
  status text DEFAULT 'Ativo',
  created_at timestamptz NOT NULL DEFAULT now(),
  is_ativo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  perfil text NOT NULL DEFAULT 'colaborador_administrativo'
    CHECK (perfil IN ('colaborador_administrativo', 'alta_gestao', 'prestador')),
  status_aprovacao text NOT NULL DEFAULT 'aprovado'
    CHECK (status_aprovacao IN ('pendente', 'aprovado', 'rejeitado')),
  aprovado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  aprovado_em timestamptz,
  ubt_slug text
);

-- Publicação idempotente em supabase_realtime (coco_pontos e coco_caminhoes)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'coco_pontos'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.coco_pontos;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'coco_caminhoes'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.coco_caminhoes;
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. LIMPEZA DE POLICIES LEGADAS / ABERTAS EM TODAS AS TABELAS COCO_*
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'coco_config',
        'coco_caminhoes',
        'coco_colaboradores',
        'coco_pontos',
        'coco_agenda_bairros',
        'coco_dicas_materiais',
        'coco_agenda',
        'coco_manuais'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

-- Remover função insegura is_coco_admin() que confiava em auth.jwt() -> 'user_metadata'
DROP FUNCTION IF EXISTS public.is_coco_admin();

-- -----------------------------------------------------------------------------
-- 3. FUNÇÕES CANÔNICAS DE PERMISSÃO (ZERO user_metadata)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_coco_alta_gestao()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('ubt.servicos@gmail.com', 'admin@ubt.app')
      OR EXISTS (
        SELECT 1
        FROM public.usuarios u
        WHERE public.is_current_usuario(u.id)
          AND u.role IN ('super_admin', 'superadmin', 'admin', 'cocoecia', 'cocoecia-dirigentes')
      )
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role IN ('super_admin', 'superadmin', 'admin', 'cocoecia', 'cocoecia-dirigentes')
      )
      OR EXISTS (
        SELECT 1
        FROM public.coco_colaboradores c
        WHERE public.is_current_usuario(c.user_id)
          AND c.is_ativo = true
          AND c.status_aprovacao = 'aprovado'
          AND c.perfil = 'alta_gestao'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_coco_operacional()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_coco_alta_gestao()
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.usuarios u
          WHERE public.is_current_usuario(u.id)
            AND u.role IN ('operator', 'cocoecia-colaborador')
        )
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = auth.uid()
            AND p.role IN ('operator', 'cocoecia-colaborador')
        )
        OR EXISTS (
          SELECT 1
          FROM public.coco_colaboradores c
          WHERE public.is_current_usuario(c.user_id)
            AND c.is_ativo = true
            AND c.status_aprovacao = 'aprovado'
            AND c.perfil = 'colaborador_administrativo'
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_coco_manuais()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_coco_operacional();
$$;

CREATE OR REPLACE FUNCTION public.check_is_coco_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_coco_alta_gestao();
$$;

CREATE OR REPLACE FUNCTION public.is_coco_field_collaborator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_coco_operacional()
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.coco_colaboradores c
          WHERE public.is_current_usuario(c.user_id)
            AND c.is_ativo = true
            AND c.status_aprovacao = 'aprovado'
            AND c.perfil IN ('prestador', 'colaborador_administrativo', 'alta_gestao')
        )
        OR EXISTS (
          SELECT 1
          FROM public.coco_caminhoes cam
          WHERE public.is_current_usuario(cam.prestador_id)
            AND cam.status_aprovacao IN ('approved', 'aprovado')
        )
      )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_coco_alta_gestao() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_coco_operacional() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_coco_manuais() TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_is_coco_manager() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_coco_field_collaborator() TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. TRIGGERS DE GUARDA CONTRA AUTO-APROVAÇÃO E ESCALAÇÃO DE PRIVILÉGIO
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_coco_caminhoes_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NEW.status_aprovacao IS DISTINCT FROM OLD.status_aprovacao
     AND NOT public.is_coco_operacional() THEN
    RAISE EXCEPTION 'Apenas gestores operacionais Côco & Cia podem alterar status_aprovacao da frota.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_coco_caminhoes_approval ON public.coco_caminhoes;
CREATE TRIGGER trg_guard_coco_caminhoes_approval
  BEFORE UPDATE ON public.coco_caminhoes
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_coco_caminhoes_approval();

CREATE OR REPLACE FUNCTION public.guard_coco_colaboradores_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_coco_alta_gestao() THEN
    IF TG_OP = 'DELETE' THEN
      IF OLD.perfil = 'alta_gestao' THEN
        RAISE EXCEPTION 'Apenas Alta Gestão Côco & Cia ou Superadmin UBT pode remover vínculos de Alta Gestão.'
          USING ERRCODE = '42501';
      END IF;
      RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF OLD.perfil = 'alta_gestao' OR NEW.perfil = 'alta_gestao' THEN
        RAISE EXCEPTION 'Apenas Alta Gestão Côco & Cia ou Superadmin UBT pode alterar ou promover vínculos para Alta Gestão.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'INSERT' THEN
      IF NEW.perfil = 'alta_gestao' THEN
        RAISE EXCEPTION 'Apenas Alta Gestão Côco & Cia ou Superadmin UBT pode criar vínculos de Alta Gestão.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_coco_colaboradores_escalation ON public.coco_colaboradores;
CREATE TRIGGER trg_guard_coco_colaboradores_escalation
  BEFORE INSERT OR UPDATE OR DELETE ON public.coco_colaboradores
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_coco_colaboradores_escalation();

-- -----------------------------------------------------------------------------
-- 5. POLICIES RLS FECHADAS (TODAS AS 8 TABELAS COCO_*)
-- -----------------------------------------------------------------------------
ALTER TABLE public.coco_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coco_caminhoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coco_colaboradores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coco_pontos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coco_agenda_bairros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coco_dicas_materiais ENABLE ROW LEVEL SECURITY;

-- 5.1 coco_config: leitura pública, escrita exclusiva Alta Gestão / Superadmin
CREATE POLICY coco_config_select_public
  ON public.coco_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY coco_config_manage_alta_gestao
  ON public.coco_config
  FOR ALL
  TO authenticated
  USING (public.is_coco_alta_gestao())
  WITH CHECK (public.is_coco_alta_gestao());

-- 5.2 coco_caminhoes: leitura para mapa, INSERT/DELETE operacional, UPDATE operacional ou vinculado
CREATE POLICY coco_caminhoes_select_public
  ON public.coco_caminhoes
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY coco_caminhoes_insert_operacional
  ON public.coco_caminhoes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_coco_operacional());

CREATE POLICY coco_caminhoes_delete_operacional
  ON public.coco_caminhoes
  FOR DELETE
  TO authenticated
  USING (public.is_coco_operacional());

CREATE POLICY coco_caminhoes_update_operacional_or_linked
  ON public.coco_caminhoes
  FOR UPDATE
  TO authenticated
  USING (
    public.is_coco_operacional()
    OR public.is_current_usuario(prestador_id)
    OR EXISTS (
      SELECT 1
      FROM public.coco_colaboradores c
      WHERE public.is_current_usuario(c.user_id)
        AND c.is_ativo = true
        AND c.status_aprovacao = 'aprovado'
        AND c.id = ANY (COALESCE(coco_caminhoes.colaboradores_ids, '{}'::uuid[]))
    )
  )
  WITH CHECK (
    public.is_coco_operacional()
    OR (
      (
        public.is_current_usuario(prestador_id)
        OR EXISTS (
          SELECT 1
          FROM public.coco_colaboradores c
          WHERE public.is_current_usuario(c.user_id)
            AND c.is_ativo = true
            AND c.status_aprovacao = 'aprovado'
            AND c.id = ANY (COALESCE(coco_caminhoes.colaboradores_ids, '{}'::uuid[]))
        )
      )
      AND status_aprovacao IN ('approved', 'aprovado')
    )
  );

-- 5.3 coco_colaboradores: ZERO leitura anônima; apenas próprio usuário, operacional ou admin
CREATE POLICY coco_colaboradores_select_restricted
  ON public.coco_colaboradores
  FOR SELECT
  TO authenticated
  USING (
    public.is_current_usuario(user_id)
    OR public.is_coco_operacional()
    OR public.is_admin()
  );

CREATE POLICY coco_colaboradores_self_request_insert
  ON public.coco_colaboradores
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_current_usuario(user_id)
    AND status_aprovacao = 'pendente'
    AND perfil = 'prestador'
  );

CREATE POLICY coco_colaboradores_manage_operacional
  ON public.coco_colaboradores
  FOR ALL
  TO authenticated
  USING (public.is_coco_operacional())
  WITH CHECK (
    public.is_coco_operacional()
    AND (public.is_coco_alta_gestao() OR perfil <> 'alta_gestao')
  );

-- 5.4 coco_pontos: ZERO leitura pública; dono, colaborador de campo ou operacional
CREATE POLICY coco_pontos_select_restricted
  ON public.coco_pontos
  FOR SELECT
  TO authenticated
  USING (
    public.is_current_usuario(tomador_id)
    OR public.is_coco_field_collaborator()
    OR public.is_coco_operacional()
  );

CREATE POLICY coco_pontos_insert_tomador
  ON public.coco_pontos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_current_usuario(tomador_id)
    AND status = 'aguardando'
  );

CREATE POLICY coco_pontos_update_restricted
  ON public.coco_pontos
  FOR UPDATE
  TO authenticated
  USING (
    public.is_coco_operacional()
    OR public.is_coco_field_collaborator()
    OR (public.is_current_usuario(tomador_id) AND status = 'aguardando')
  )
  WITH CHECK (
    public.is_coco_operacional()
    OR public.is_coco_field_collaborator()
    OR (public.is_current_usuario(tomador_id) AND status IN ('aguardando', 'recusado'))
  );

CREATE POLICY coco_pontos_delete_operacional
  ON public.coco_pontos
  FOR DELETE
  TO authenticated
  USING (public.is_coco_operacional());

-- 5.5 coco_agenda_bairros: leitura pública + escrita operacional (DESBLOQUEIA AdminCocoAgenda!)
CREATE POLICY coco_agenda_bairros_select_public
  ON public.coco_agenda_bairros
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY coco_agenda_bairros_manage_operacional
  ON public.coco_agenda_bairros
  FOR ALL
  TO authenticated
  USING (public.is_coco_operacional())
  WITH CHECK (public.is_coco_operacional());

-- 5.6 coco_dicas_materiais: leitura pública + escrita operacional
CREATE POLICY coco_dicas_materiais_select_public
  ON public.coco_dicas_materiais
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY coco_dicas_materiais_manage_operacional
  ON public.coco_dicas_materiais
  FOR ALL
  TO authenticated
  USING (public.is_coco_operacional())
  WITH CHECK (public.is_coco_operacional());

-- 5.7 Tabelas legadas vazias coco_agenda e coco_manuais: acesso restrito exclusivamente a is_admin()
DO $$
BEGIN
  IF to_regclass('public.coco_agenda') IS NOT NULL THEN
    ALTER TABLE public.coco_agenda ENABLE ROW LEVEL SECURITY;
    CREATE POLICY coco_agenda_admin_only
      ON public.coco_agenda
      FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF to_regclass('public.coco_manuais') IS NOT NULL THEN
    ALTER TABLE public.coco_manuais ENABLE ROW LEVEL SECURITY;
    CREATE POLICY coco_manuais_admin_only
      ON public.coco_manuais
      FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. STORAGE: FECHAMENTO DO BUCKET `entidades` + NOVO BUCKET `coco-pontos`
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Auth_Insert_Entidades_Bucket" ON storage.objects;
DROP POLICY IF EXISTS "Auth_Update_Entidades_Bucket" ON storage.objects;
DROP POLICY IF EXISTS "entidades_insert_alta_gestao" ON storage.objects;
DROP POLICY IF EXISTS "entidades_update_alta_gestao" ON storage.objects;
DROP POLICY IF EXISTS "entidades_delete_alta_gestao" ON storage.objects;

CREATE POLICY "entidades_insert_alta_gestao"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'entidades' AND public.is_coco_alta_gestao());

CREATE POLICY "entidades_update_alta_gestao"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'entidades' AND public.is_coco_alta_gestao())
  WITH CHECK (bucket_id = 'entidades' AND public.is_coco_alta_gestao());

CREATE POLICY "entidades_delete_alta_gestao"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'entidades' AND public.is_coco_alta_gestao());

-- Novo bucket privado `coco-pontos` para fotos de descarte (substituirá base64 na Fase 2)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'coco-pontos',
  'coco-pontos',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "coco_pontos_storage_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "coco_pontos_storage_update_own" ON storage.objects;
DROP POLICY IF EXISTS "coco_pontos_storage_delete_own_or_ops" ON storage.objects;
DROP POLICY IF EXISTS "coco_pontos_storage_select_authorized" ON storage.objects;

CREATE POLICY "coco_pontos_storage_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'coco-pontos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "coco_pontos_storage_update_own"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'coco-pontos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'coco-pontos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "coco_pontos_storage_delete_own_or_ops"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'coco-pontos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_coco_operacional()
    )
  );

CREATE POLICY "coco_pontos_storage_select_authorized"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'coco-pontos'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_coco_field_collaborator()
      OR public.is_coco_operacional()
    )
  );

-- -----------------------------------------------------------------------------
-- 7. BLINDAGEM DE RPCS (gerenciar_vinculo_colaborador_coco, confirmar_coleta_ponto_coco,
--    resolver_usuario_por_slug_ubt e resolve_padrinho_by_vanity_slug)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gerenciar_vinculo_colaborador_coco(
  p_colaborador_id uuid,
  p_acao text,
  p_perfil text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_colab record;
  v_perfil text;
  v_target_role text;
  v_current_role text;
  v_caller_alta_gestao boolean;
  v_caller_nome text;
  v_caller_email text;
BEGIN
  IF NOT public.is_coco_operacional() THEN
    RAISE EXCEPTION 'Permissão negada para gerenciar colaboradores da Côco & Cia.'
      USING ERRCODE = '42501';
  END IF;

  v_caller_alta_gestao := public.is_coco_alta_gestao();

  SELECT * INTO v_colab
  FROM public.coco_colaboradores
  WHERE id = p_colaborador_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Colaborador não encontrado.';
  END IF;

  v_perfil := COALESCE(p_perfil, v_colab.perfil, 'colaborador_administrativo');
  IF v_perfil NOT IN ('colaborador_administrativo', 'alta_gestao', 'prestador') THEN
    RAISE EXCEPTION 'Perfil inválido: %', v_perfil;
  END IF;

  -- Bloqueio estrito de escalação de privilégio: colaborador operacional nunca promove ou altera Alta Gestão
  IF NOT v_caller_alta_gestao THEN
    IF v_colab.perfil = 'alta_gestao' OR v_perfil = 'alta_gestao' THEN
      RAISE EXCEPTION 'Permissão negada: apenas Alta Gestão Côco & Cia ou Superadmin UBT pode gerenciar vínculos de Alta Gestão.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_colab.user_id IS NOT NULL THEN
    SELECT role INTO v_current_role FROM public.usuarios WHERE id = v_colab.user_id;
    IF NOT v_caller_alta_gestao AND COALESCE(v_current_role, '') IN ('cocoecia', 'cocoecia-dirigentes', 'admin', 'superadmin', 'super_admin') THEN
      RAISE EXCEPTION 'Permissão negada para alterar conta de Alta Gestão ou Admin.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_acao = 'aprovar' THEN
    UPDATE public.coco_colaboradores
    SET
      status_aprovacao = 'aprovado',
      perfil = v_perfil,
      is_ativo = true,
      status = 'Ativo',
      aprovado_por = auth.uid(),
      aprovado_em = now(),
      updated_at = now()
    WHERE id = p_colaborador_id;

    IF v_colab.user_id IS NOT NULL THEN
      IF COALESCE(v_current_role, '') NOT IN ('admin', 'superadmin', 'super_admin') THEN
        IF v_perfil = 'alta_gestao' THEN
          v_target_role := 'cocoecia-dirigentes';
        ELSIF v_perfil = 'colaborador_administrativo' THEN
          v_target_role := 'cocoecia-colaborador';
        ELSE
          v_target_role := CASE
            WHEN v_current_role IN ('cocoecia-dirigentes', 'cocoecia-colaborador', 'cocoecia') THEN 'tomador'
            ELSE COALESCE(v_current_role, 'tomador')
          END;
        END IF;

        UPDATE public.usuarios SET role = v_target_role, updated_at = now() WHERE id = v_colab.user_id;
        UPDATE public.profiles SET role = v_target_role WHERE id = v_colab.user_id;
      END IF;
    END IF;

  ELSIF p_acao = 'rejeitar' THEN
    UPDATE public.coco_colaboradores
    SET
      status_aprovacao = 'rejeitado',
      is_ativo = false,
      status = 'Inativo',
      updated_at = now()
    WHERE id = p_colaborador_id;

  ELSIF p_acao = 'alterar_perfil' THEN
    UPDATE public.coco_colaboradores
    SET
      perfil = v_perfil,
      updated_at = now()
    WHERE id = p_colaborador_id;

    IF v_colab.user_id IS NOT NULL AND v_colab.status_aprovacao = 'aprovado' THEN
      IF COALESCE(v_current_role, '') NOT IN ('admin', 'superadmin', 'super_admin') THEN
        IF v_perfil = 'alta_gestao' THEN
          v_target_role := 'cocoecia-dirigentes';
        ELSIF v_perfil = 'colaborador_administrativo' THEN
          v_target_role := 'cocoecia-colaborador';
        ELSE
          v_target_role := CASE
            WHEN v_current_role IN ('cocoecia-dirigentes', 'cocoecia-colaborador', 'cocoecia') THEN 'tomador'
            ELSE COALESCE(v_current_role, 'tomador')
          END;
        END IF;

        UPDATE public.usuarios SET role = v_target_role, updated_at = now() WHERE id = v_colab.user_id;
        UPDATE public.profiles SET role = v_target_role WHERE id = v_colab.user_id;
      END IF;
    END IF;

  ELSE
    RAISE EXCEPTION 'Ação inválida: %', p_acao;
  END IF;

  -- Trilha de auditoria administrativa
  BEGIN
    SELECT COALESCE(u.nome, 'Gestor Côco & Cia'), COALESCE(u.email, auth.jwt() ->> 'email', '')
      INTO v_caller_nome, v_caller_email
    FROM public.usuarios u
    WHERE public.is_current_usuario(u.id)
    LIMIT 1;

    INSERT INTO public.admin_audit_logs (
      admin_id,
      admin_nome,
      admin_email,
      acao,
      categoria,
      modulo,
      entidade,
      registro_id,
      valor_anterior,
      valor_novo,
      resultado,
      criticidade
    ) VALUES (
      auth.uid(),
      COALESCE(v_caller_nome, 'Gestor Côco & Cia'),
      COALESCE(v_caller_email, auth.jwt() ->> 'email', ''),
      'coco_colaborador_' || p_acao,
      'coco_cia',
      'admin_coco_colaboradores',
      'coco_colaboradores',
      p_colaborador_id::text,
      jsonb_build_object(
        'perfil', v_colab.perfil,
        'status_aprovacao', v_colab.status_aprovacao,
        'is_ativo', v_colab.is_ativo
      ),
      jsonb_build_object(
        'perfil', v_perfil,
        'acao', p_acao,
        'target_role', v_target_role
      ),
      'sucesso',
      CASE WHEN v_perfil = 'alta_gestao' OR v_colab.perfil = 'alta_gestao' THEN 'alta' ELSE 'media' END
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'colaborador_id', p_colaborador_id,
    'acao', p_acao,
    'perfil', v_perfil
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.confirmar_coleta_ponto_coco(
  p_ponto_id uuid,
  p_caminhao_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ponto record;
  v_colab_nome text;
  v_target_caminhao uuid;
BEGIN
  IF NOT public.is_coco_field_collaborator() THEN
    RAISE EXCEPTION 'Permissão negada: apenas colaboradores ativos da Côco & Cia podem confirmar coletas.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ponto
  FROM public.coco_pontos
  WHERE id = p_ponto_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ponto de coleta não encontrado.';
  END IF;

  IF v_ponto.status = 'coletado' THEN
    RETURN jsonb_build_object('ok', true, 'already_collected', true, 'ponto_id', p_ponto_id);
  END IF;

  SELECT COALESCE(c.nome, u.nome, 'Equipe Côco & Cia') INTO v_colab_nome
  FROM public.usuarios u
  LEFT JOIN public.coco_colaboradores c ON c.user_id = u.id AND c.is_ativo = true
  WHERE public.is_current_usuario(u.id)
  LIMIT 1;

  v_target_caminhao := COALESCE(p_caminhao_id, v_ponto.caminhao_id);

  UPDATE public.coco_pontos
  SET
    status = 'coletado',
    coletado_at = now(),
    coletado_por = auth.uid(),
    coletado_por_nome = COALESCE(v_colab_nome, 'Equipe Côco & Cia'),
    caminhao_id = COALESCE(v_target_caminhao, caminhao_id)
  WHERE id = p_ponto_id;

  IF v_target_caminhao IS NOT NULL THEN
    UPDATE public.coco_caminhoes
    SET
      collections_today = COALESCE(collections_today, 0) + 1,
      total_collections = COALESCE(total_collections, 0) + 1,
      updated_at = now()
    WHERE id = v_target_caminhao;
  END IF;

  IF v_ponto.tomador_id IS NOT NULL THEN
    INSERT INTO public.in_app_notifications (user_id, title, message, read_status, link)
    VALUES (
      v_ponto.tomador_id,
      '♻️ Pacote Recolhido pela Côco & Cia!',
      'Confirmamos que seu pacote reciclável informado em "' || COALESCE(v_ponto.address, 'endereço informado') || '" foi recolhido com sucesso!',
      false,
      '/app/coco'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'ponto_id', p_ponto_id,
    'tomador_id', v_ponto.tomador_id,
    'coletado_por_nome', COALESCE(v_colab_nome, 'Equipe Côco & Cia'),
    'coletado_at', now()
  );
END;
$$;

-- Nova RPC segura para resolução de ?ref=<slug> (usuários + vanity_slug Côco & Cia) sem expor public.usuarios
CREATE OR REPLACE FUNCTION public.resolve_padrinho_by_vanity_slug(p_slug text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
  v_user_id uuid;
  v_coco_slug text;
BEGIN
  v_clean := LOWER(REGEXP_REPLACE(TRIM(COALESCE(p_slug, '')), '^@+', ''));
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  -- 1. Busca direta em public.usuarios.referral_code (case-insensitive)
  SELECT u.id INTO v_user_id
  FROM public.usuarios u
  WHERE LOWER(TRIM(COALESCE(u.referral_code, ''))) = v_clean
  ORDER BY u.created_at ASC
  LIMIT 1;

  IF v_user_id IS NOT NULL THEN
    RETURN v_user_id;
  END IF;

  -- 2. Verifica vanity_slug oficial da Côco & Cia em public.coco_config
  SELECT LOWER(TRIM(COALESCE(vanity_slug, ''))) INTO v_coco_slug
  FROM public.coco_config
  WHERE id = 1
  LIMIT 1;

  IF v_coco_slug <> '' AND v_coco_slug = v_clean THEN
    -- 2a. Conta oficial com role cocoecia / cocoecia-dirigentes
    SELECT u.id INTO v_user_id
    FROM public.usuarios u
    WHERE u.role IN ('cocoecia', 'cocoecia-dirigentes')
    ORDER BY u.created_at ASC
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
      RETURN v_user_id;
    END IF;

    -- 2b. Vínculo ativo de Alta Gestão em coco_colaboradores
    SELECT c.user_id INTO v_user_id
    FROM public.coco_colaboradores c
    WHERE c.user_id IS NOT NULL
      AND c.is_ativo = true
      AND c.status_aprovacao = 'aprovado'
      AND c.perfil = 'alta_gestao'
    ORDER BY c.created_at ASC
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
      RETURN v_user_id;
    END IF;

    -- 2c. Fallback para conta cujo referral_code inicia com coco
    SELECT u.id INTO v_user_id
    FROM public.usuarios u
    WHERE LOWER(COALESCE(u.referral_code, '')) LIKE 'coco%'
    ORDER BY u.created_at ASC
    LIMIT 1;

    RETURN v_user_id;
  END IF;

  RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public.gerenciar_vinculo_colaborador_coco(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_coleta_ponto_coco(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_padrinho_by_vanity_slug(text) TO anon, authenticated;

-- Reload schema do PostgREST
NOTIFY pgrst, 'reload schema';
