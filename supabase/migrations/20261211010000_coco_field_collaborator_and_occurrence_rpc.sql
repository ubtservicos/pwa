-- v1.39.7: Coco&Cia field collaborator recognition via association_memberships + occurrence/refusal RPC
-- 100% pure DDL/RPC (zero seed/test data — safe for both Homologação and Produção).

ALTER TABLE public.coco_pontos
  ADD COLUMN IF NOT EXISTS motivo_ocorrencia text;

CREATE OR REPLACE FUNCTION public.is_coco_field_collaborator()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    public.is_coco_operacional()
    OR (
      auth.uid() IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.association_memberships m
          WHERE public.is_current_usuario(m.user_id)
            AND m.is_active = true
            AND m.categoria = 'coleta_seletiva'
            AND m.role IN ('prestador', 'colaborador', 'gerencia', 'gestao')
        )
        OR EXISTS (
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
$function$;

CREATE OR REPLACE FUNCTION public.registrar_ocorrencia_ponto_coco(
  p_ponto_id uuid,
  p_motivo text,
  p_caminhao_id uuid DEFAULT NULL::uuid
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ponto record;
  v_motivo text := left(btrim(COALESCE(p_motivo, '')), 240);
  v_colab_nome text;
  v_target_caminhao uuid;
BEGIN
  IF NOT public.is_coco_field_collaborator() THEN
    RAISE EXCEPTION 'Permissão negada: apenas colaboradores ativos da Côco & Cia podem registrar ocorrências.'
      USING ERRCODE = '42501';
  END IF;

  IF v_motivo = '' THEN
    RAISE EXCEPTION 'Informe o motivo da ocorrência.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ponto
  FROM public.coco_pontos
  WHERE id = p_ponto_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ponto de coleta não encontrado.';
  END IF;

  IF v_ponto.status = 'coletado' THEN
    RAISE EXCEPTION 'Este ponto já foi confirmado como coletado.';
  END IF;

  SELECT COALESCE(c.nome, u.nome, 'Equipe Côco & Cia') INTO v_colab_nome
  FROM public.usuarios u
  LEFT JOIN public.coco_colaboradores c ON c.user_id = u.id AND c.is_ativo = true
  WHERE public.is_current_usuario(u.id)
  LIMIT 1;

  v_target_caminhao := COALESCE(p_caminhao_id, v_ponto.caminhao_id);

  UPDATE public.coco_pontos
  SET
    status = 'recusado',
    motivo_ocorrencia = v_motivo,
    coletado_por = auth.uid(),
    coletado_por_nome = COALESCE(v_colab_nome, 'Equipe Côco & Cia'),
    caminhao_id = COALESCE(v_target_caminhao, caminhao_id)
  WHERE id = p_ponto_id;

  IF v_ponto.tomador_id IS NOT NULL THEN
    INSERT INTO public.in_app_notifications (user_id, title, message, read_status, link)
    VALUES (
      v_ponto.tomador_id,
      '⚠️ Ocorrência na Coleta — Côco & Cia',
      'Não foi possível concluir a coleta em "' || COALESCE(v_ponto.address, 'endereço informado') || '". Motivo: ' || v_motivo,
      false,
      '/app/coco'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'ponto_id', p_ponto_id,
    'status', 'recusado',
    'motivo_ocorrencia', v_motivo,
    'coletado_por_nome', COALESCE(v_colab_nome, 'Equipe Côco & Cia')
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.is_coco_field_collaborator() TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_ocorrencia_ponto_coco(uuid, text, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
