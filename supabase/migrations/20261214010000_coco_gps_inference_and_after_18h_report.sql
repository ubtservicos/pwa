-- ============================================================================
-- v1.45.0 — Côco & Cia: Coleta por Inferência Automática de GPS +
--           Reporte "NÃO HOUVE COLETA" pelo Morador após as 18h (America/Sao_Paulo)
-- 100% DDL pura e idempotente (ZERO seeds / ZERO alteração de dados de negócio)
-- ============================================================================

-- 1. Colunas de inferência GPS e reporte de não-coleta em public.coco_pontos
ALTER TABLE public.coco_pontos
  ADD COLUMN IF NOT EXISTS coleta_inferida boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS coleta_inferida_at timestamptz,
  ADD COLUMN IF NOT EXISTS coleta_inferida_distancia_m numeric(8,2),
  ADD COLUMN IF NOT EXISTS coleta_inferida_veiculo_id uuid REFERENCES public.coco_caminhoes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS nao_houve_coleta boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS nao_houve_coleta_at timestamptz,
  ADD COLUMN IF NOT EXISTS nao_houve_coleta_observacao text;

-- 2. Ampliar constraint de status para suportar 'nao_coletado'
ALTER TABLE public.coco_pontos
  DROP CONSTRAINT IF EXISTS coco_pontos_status_check;

ALTER TABLE public.coco_pontos
  ADD CONSTRAINT coco_pontos_status_check
  CHECK (status = ANY (ARRAY['aguardando'::text, 'confirmado'::text, 'coletado'::text, 'recusado'::text, 'nao_coletado'::text]));

CREATE INDEX IF NOT EXISTS idx_coco_pontos_status_created_at
  ON public.coco_pontos (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coco_pontos_nao_houve_coleta
  ON public.coco_pontos (nao_houve_coleta, created_at DESC)
  WHERE nao_houve_coleta = true;

-- 3. RPC atômica: inferência automática de coletas a partir do ping GPS do caminhão online
CREATE OR REPLACE FUNCTION public.coco_infer_collections_from_truck_gps(
  p_lat double precision,
  p_lng double precision,
  p_radius_m double precision DEFAULT 80,
  p_caminhao_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_radius_m double precision := LEAST(GREATEST(COALESCE(p_radius_m, 80), 10), 500);
  v_now timestamptz := now();
  v_today_sp date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_colab_nome text;
  v_target_caminhao uuid;
  v_rec record;
  v_inferred_count integer := 0;
  v_inferred_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF NOT public.is_coco_field_collaborator() THEN
    RAISE EXCEPTION 'Permissão negada: apenas colaboradores ativos da Côco & Cia podem registrar telemetria de coleta.'
      USING ERRCODE = '42501';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR abs(p_lat) > 90 OR abs(p_lng) > 180 THEN
    RAISE EXCEPTION 'Coordenadas GPS inválidas para inferência de coleta.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(c.nome, u.nome, 'Equipe Côco & Cia') INTO v_colab_nome
  FROM public.usuarios u
  LEFT JOIN public.coco_colaboradores c ON c.user_id = u.id AND c.is_ativo = true
  WHERE public.is_current_usuario(u.id)
  LIMIT 1;

  v_target_caminhao := p_caminhao_id;
  IF v_target_caminhao IS NULL THEN
    SELECT cam.id INTO v_target_caminhao
    FROM public.coco_caminhoes cam
    WHERE cam.status_aprovacao = 'approved'
      AND cam.is_online = true
      AND (
        cam.prestador_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.coco_colaboradores col
          WHERE col.user_id = auth.uid()
            AND col.is_ativo = true
            AND col.id = ANY(COALESCE(cam.colaboradores_ids, ARRAY[]::uuid[]))
        )
      )
    ORDER BY cam.updated_at DESC NULLS LAST
    LIMIT 1;
  END IF;

  FOR v_rec IN
    SELECT
      p.id,
      p.tomador_id,
      p.address,
      p.caminhao_id,
      (
        2.0 * 6371000.0 * asin(
          sqrt(
            LEAST(
              1.0,
              GREATEST(
                0.0,
                power(sin(radians((p.lat::double precision - p_lat) / 2.0)), 2) +
                cos(radians(p_lat)) *
                cos(radians(p.lat::double precision)) *
                power(sin(radians((p.lng::double precision - p_lng) / 2.0)), 2)
              )
            )
          )
        )
      ) AS dist_m
    FROM public.coco_pontos p
    WHERE p.status IN ('aguardando', 'confirmado')
      AND COALESCE(p.nao_houve_coleta, false) = false
      AND p.created_at <= v_now
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date = v_today_sp
    FOR UPDATE SKIP LOCKED
  LOOP
    IF v_rec.dist_m <= v_radius_m THEN
      UPDATE public.coco_pontos
      SET
        status = 'coletado',
        coletado_at = v_now,
        coletado_por = auth.uid(),
        coletado_por_nome = COALESCE(v_colab_nome, 'Equipe Côco & Cia'),
        caminhao_id = COALESCE(v_target_caminhao, caminhao_id),
        coleta_inferida = true,
        coleta_inferida_at = v_now,
        coleta_inferida_distancia_m = round(v_rec.dist_m::numeric, 2),
        coleta_inferida_veiculo_id = COALESCE(v_target_caminhao, caminhao_id)
      WHERE id = v_rec.id;

      v_inferred_count := v_inferred_count + 1;
      v_inferred_ids := array_append(v_inferred_ids, v_rec.id);

      IF v_rec.tomador_id IS NOT NULL THEN
        INSERT INTO public.in_app_notifications (user_id, title, message, read_status, link)
        VALUES (
          v_rec.tomador_id,
          '♻️ Passagem do Caminhão Côco & Cia Registrada!',
          'O caminhão da Côco & Cia passou pelo endereço "' || COALESCE(v_rec.address, 'endereço informado') || '" e registrou a coleta automaticamente. Caso não tenha sido recolhido, você poderá avisar após as 18h.',
          false,
          '/app/coco'
        );
      END IF;
    END IF;
  END LOOP;

  IF v_inferred_count > 0 AND v_target_caminhao IS NOT NULL THEN
    UPDATE public.coco_caminhoes
    SET
      collections_today = COALESCE(collections_today, 0) + v_inferred_count,
      total_collections = COALESCE(total_collections, 0) + v_inferred_count,
      updated_at = v_now
    WHERE id = v_target_caminhao;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'inferred_count', v_inferred_count,
    'inferred_ids', v_inferred_ids,
    'radius_m', v_radius_m,
    'caminhao_id', v_target_caminhao
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.coco_infer_collections_from_truck_gps(double precision, double precision, double precision, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coco_infer_collections_from_truck_gps(double precision, double precision, double precision, uuid) TO authenticated, service_role;

-- 4. RPC atômica: morador reporta "NÃO HOUVE COLETA" estritamente após as 18h (America/Sao_Paulo)
CREATE OR REPLACE FUNCTION public.coco_report_not_collected(
  p_ponto_id uuid,
  p_observacao text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ponto record;
  v_now timestamptz := now();
  v_now_sp timestamp := now() AT TIME ZONE 'America/Sao_Paulo';
  v_ponto_date_sp date;
  v_obs text := NULLIF(left(btrim(COALESCE(p_observacao, '')), 400), '');
  v_was_inferred_collected boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ponto
  FROM public.coco_pontos
  WHERE id = p_ponto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ponto de coleta não encontrado.'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT (v_ponto.tomador_id = auth.uid() OR public.is_current_usuario(v_ponto.tomador_id)) THEN
    RAISE EXCEPTION 'Permissão negada: apenas o morador que cadastrou este ponto pode reportar ausência de coleta.'
      USING ERRCODE = '42501';
  END IF;

  v_ponto_date_sp := (COALESCE(v_ponto.created_at, v_now) AT TIME ZONE 'America/Sao_Paulo')::date;

  -- Trava rigorosa de horário no servidor (America/Sao_Paulo >= 18:00 do dia da coleta ou dia posterior)
  IF v_now_sp::date < v_ponto_date_sp
     OR (v_now_sp::date = v_ponto_date_sp AND EXTRACT(HOUR FROM v_now_sp) < 18) THEN
    RAISE EXCEPTION 'before_18h_not_allowed'
      USING ERRCODE = 'P0001',
            DETAIL = 'O reporte de ausência de coleta só é liberado a partir das 18:00 (horário de Brasília/Ubatuba).';
  END IF;

  v_was_inferred_collected := (v_ponto.status = 'coletado' AND COALESCE(v_ponto.coleta_inferida, false) = true);

  UPDATE public.coco_pontos
  SET
    status = 'nao_coletado',
    nao_houve_coleta = true,
    nao_houve_coleta_at = v_now,
    nao_houve_coleta_observacao = v_obs,
    motivo_ocorrencia = COALESCE(left(v_obs, 240), 'Morador informou que não houve coleta após as 18h')
  WHERE id = p_ponto_id;

  IF v_was_inferred_collected AND COALESCE(v_ponto.coleta_inferida_veiculo_id, v_ponto.caminhao_id) IS NOT NULL THEN
    UPDATE public.coco_caminhoes
    SET
      collections_today = GREATEST(0, COALESCE(collections_today, 0) - 1),
      total_collections = GREATEST(0, COALESCE(total_collections, 0) - 1),
      updated_at = v_now
    WHERE id = COALESCE(v_ponto.coleta_inferida_veiculo_id, v_ponto.caminhao_id);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'ponto_id', p_ponto_id,
    'status', 'nao_coletado',
    'nao_houve_coleta', true,
    'nao_houve_coleta_at', v_now,
    'nao_houve_coleta_observacao', v_obs
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.coco_report_not_collected(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.coco_report_not_collected(uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
