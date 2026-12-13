-- v1.39.8: Agenda Inteligente Côco & Cia (Controle: 07.2025)
-- Evolui public.coco_agenda_bairros com modalidades, turnos, frequência (semanal/quinzenal),
-- apelidos, referência geográfica, coordenadas de referência (desambiguação dos dois Sumarés) e ordem de rota.
-- 100% idempotente e seguro para Homologação e Produção (NÃO toca em usuários, pedidos ou tabelas fiscais).

ALTER TABLE public.coco_agenda_bairros
  ADD COLUMN IF NOT EXISTS modalidade text NOT NULL DEFAULT 'porta_a_porta',
  ADD COLUMN IF NOT EXISTS turno text NOT NULL DEFAULT 'manha',
  ADD COLUMN IF NOT EXISTS frequencia text NOT NULL DEFAULT 'semanal',
  ADD COLUMN IF NOT EXISTS apelidos text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS referencia_geo text,
  ADD COLUMN IF NOT EXISTS lat_ref double precision,
  ADD COLUMN IF NOT EXISTS lng_ref double precision,
  ADD COLUMN IF NOT EXISTS ordem_rota integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS versao_controle text;

ALTER TABLE public.coco_agenda_bairros
  ALTER COLUMN horario_inicio SET DEFAULT '08:00',
  ALTER COLUMN horario_fim SET DEFAULT '12:00';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coco_agenda_bairros'::regclass
      AND conname = 'coco_agenda_bairros_modalidade_check'
  ) THEN
    ALTER TABLE public.coco_agenda_bairros
      ADD CONSTRAINT coco_agenda_bairros_modalidade_check
      CHECK (modalidade IN ('porta_a_porta', 'pev', 'ponto_coleta', 'coleta_pontual'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coco_agenda_bairros'::regclass
      AND conname = 'coco_agenda_bairros_turno_check'
  ) THEN
    ALTER TABLE public.coco_agenda_bairros
      ADD CONSTRAINT coco_agenda_bairros_turno_check
      CHECK (turno IN ('manha', 'tarde'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.coco_agenda_bairros'::regclass
      AND conname = 'coco_agenda_bairros_frequencia_check'
  ) THEN
    ALTER TABLE public.coco_agenda_bairros
      ADD CONSTRAINT coco_agenda_bairros_frequencia_check
      CHECK (frequencia IN ('semanal', 'quinzenal'));
  END IF;
END $$;

-- Mantém is_active e ativo sempre sincronizados para retrocompatibilidade
CREATE OR REPLACE FUNCTION public.trg_fn_sync_coco_agenda_active_flags()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_active IS NULL AND NEW.ativo IS NOT NULL THEN
      NEW.is_active := NEW.ativo;
    ELSIF NEW.ativo IS NULL AND NEW.is_active IS NOT NULL THEN
      NEW.ativo := NEW.is_active;
    ELSIF NEW.is_active IS NULL AND NEW.ativo IS NULL THEN
      NEW.is_active := true;
      NEW.ativo := true;
    ELSE
      NEW.ativo := NEW.is_active;
    END IF;
  ELSE
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      NEW.ativo := COALESCE(NEW.is_active, true);
    ELSIF NEW.ativo IS DISTINCT FROM OLD.ativo THEN
      NEW.is_active := COALESCE(NEW.ativo, true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_coco_agenda_active_flags ON public.coco_agenda_bairros;
CREATE TRIGGER trg_sync_coco_agenda_active_flags
  BEFORE INSERT OR UPDATE ON public.coco_agenda_bairros
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_coco_agenda_active_flags();

-- Atualiza índice único para permitir dois turnos no mesmo dia (ex.: Perequê Açu, Itaguá, Estufa II, Centro)
DROP INDEX IF EXISTS public.idx_coco_agenda_bairros_unique_dia_bairro;
CREATE UNIQUE INDEX IF NOT EXISTS idx_coco_agenda_bairros_unique_dia_turno_bairro_mod
  ON public.coco_agenda_bairros (
    lower(btrim(dia_semana)),
    lower(btrim(turno)),
    lower(btrim(bairro_nome)),
    lower(btrim(modalidade))
  );

-- Sincronização idempotente dos 57 registros oficiais da planilha Controle: 07.2025
WITH official_rows(
  dia_semana, turno, horario_inicio, horario_fim, bairro_nome, modalidade,
  frequencia, apelidos, referencia_geo, lat_ref, lng_ref, ordem_rota
) AS (
  VALUES
    -- SEGUNDA-FEIRA · MANHÃ (08:00)
    ('Segunda-feira', 'manha', '08:00', '12:00', 'Perequê Açu', 'porta_a_porta', 'semanal',
      ARRAY['Pereque Acu','Perequê-Açu','Pereque-Acu'], NULL, -23.4190::double precision, -45.0605::double precision, 10),
    ('Segunda-feira', 'manha', '08:00', '12:00', 'Coletas pontuais', 'coleta_pontual', 'semanal',
      ARRAY['Coleta pontual','Agendamento'], NULL, NULL::double precision, NULL::double precision, 20),
    ('Segunda-feira', 'manha', '08:00', '12:00', 'Pão de Açúcar', 'ponto_coleta', 'semanal',
      ARRAY['Pao de Acucar','Supermercado Pao de Acucar'], NULL, -23.4401::double precision, -45.0706::double precision, 30),

    -- SEGUNDA-FEIRA · TARDE (13:00)
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Perequê Açu', 'porta_a_porta', 'semanal',
      ARRAY['Pereque Acu','Perequê-Açu','Pereque-Acu'], NULL, -23.4190::double precision, -45.0605::double precision, 40),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Barra Seca', 'porta_a_porta', 'semanal',
      ARRAY['Praia Barra Seca','Bairro Barra Seca'], NULL, -23.4112::double precision, -45.0528::double precision, 50),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Angelim', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Angelim'], NULL, -23.4045::double precision, -45.0785::double precision, 60),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Taquaral', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Taquaral'], NULL, -23.4015::double precision, -45.0910::double precision, 70),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Sumidouro', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Sumidouro'], NULL, -23.4148::double precision, -45.0725::double precision, 80),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Usina Velha', 'porta_a_porta', 'semanal',
      ARRAY['Cachoeira da Usina Velha'], NULL, -23.4090::double precision, -45.0830::double precision, 90),
    ('Segunda-feira', 'tarde', '13:00', '17:30', 'Pedreira Baixa', 'ponto_coleta', 'semanal',
      ARRAY['Ponto Pedreira Baixa'], NULL, -23.4130::double precision, -45.0790::double precision, 100),

    -- TERÇA-FEIRA · MANHÃ (08:00)
    ('Terça-feira', 'manha', '08:00', '12:00', 'Parque Vivamar', 'porta_a_porta', 'semanal',
      ARRAY['Vivamar','Pq Vivamar','Pq. Vivamar'], NULL, -23.4288::double precision, -45.0805::double precision, 10),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Marafunda', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Marafunda'], NULL, -23.4240::double precision, -45.0890::double precision, 20),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Jardim Carolina', 'porta_a_porta', 'semanal',
      ARRAY['Carolina','Jd Carolina','Jd. Carolina'], NULL, -23.4310::double precision, -45.0880::double precision, 30),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Jardim Samambaia', 'porta_a_porta', 'semanal',
      ARRAY['Samambaia','Jd Samambaia','Jd. Samambaia'], NULL, -23.4272::double precision, -45.0950::double precision, 40),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Sumaré (ao lado Samambaia)', 'porta_a_porta', 'semanal',
      ARRAY['Sumare','Sumaré','Sumare Samambaia','Sumaré ao lado Samambaia'], 'ao lado Samambaia', -23.4285::double precision, -45.0935::double precision, 50),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Mato Dentro', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Mato Dentro'], NULL, -23.4215::double precision, -45.1020::double precision, 60),
    ('Terça-feira', 'manha', '08:00', '12:00', 'Cachoeira dos Macacos', 'porta_a_porta', 'semanal',
      ARRAY['Cachoeira Macacos'], NULL, -23.4180::double precision, -45.1100::double precision, 70),

    -- TERÇA-FEIRA · TARDE (13:00)
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Praia Grande', 'porta_a_porta', 'semanal',
      ARRAY['PG','Praia Grande Ubatuba'], NULL, -23.4690::double precision, -45.0645::double precision, 80),
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Toninhas', 'porta_a_porta', 'semanal',
      ARRAY['Praia das Toninhas'], NULL, -23.4895::double precision, -45.0760::double precision, 90),
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Morro da Moças', 'porta_a_porta', 'semanal',
      ARRAY['Morro das Moças','Morro das Mocas','Morro da Mocas'], NULL, -23.4480::double precision, -45.0840::double precision, 100),
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Parque dos Ministérios', 'porta_a_porta', 'semanal',
      ARRAY['Ministerios','Ministérios','Pq dos Ministerios','Pq Ministerios'], NULL, -23.4425::double precision, -45.0985::double precision, 110),
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Ipiranguinha', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Ipiranguinha'], NULL, -23.4375::double precision, -45.1095::double precision, 120),
    ('Terça-feira', 'tarde', '13:00', '17:30', 'Ubatuba Country', 'ponto_coleta', 'semanal',
      ARRAY['Country','Condominio Ubatuba Country','Ubatuba Country Club'], NULL, -23.4405::double precision, -45.1130::double precision, 130),

    -- QUARTA-FEIRA · MANHÃ (08:00)
    ('Quarta-feira', 'manha', '08:00', '12:00', 'Itaguá', 'porta_a_porta', 'semanal',
      ARRAY['Itagua'], NULL, -23.4525::double precision, -45.0645::double precision, 10),
    ('Quarta-feira', 'manha', '08:00', '12:00', 'Vermelha do Centro', 'porta_a_porta', 'semanal',
      ARRAY['Praia Vermelha do Centro','Vermelha Centro','PV Centro'], NULL, -23.4555::double precision, -45.0525::double precision, 20),
    ('Quarta-feira', 'manha', '08:00', '12:00', 'Tenório', 'porta_a_porta', 'semanal',
      ARRAY['Tenorio','Praia do Tenorio','Praia do Tenório'], NULL, -23.4628::double precision, -45.0585::double precision, 30),
    ('Quarta-feira', 'manha', '08:00', '12:00', 'Acaraú', 'porta_a_porta', 'semanal',
      ARRAY['Acarau','Jardim Acarau','Jardim Acaraú'], NULL, -23.4565::double precision, -45.0695::double precision, 40),
    ('Quarta-feira', 'manha', '08:00', '12:00', 'Pão de Açúcar', 'ponto_coleta', 'semanal',
      ARRAY['Pao de Acucar','Supermercado Pao de Acucar'], NULL, -23.4401::double precision, -45.0706::double precision, 50),

    -- QUARTA-FEIRA · TARDE (13:00)
    ('Quarta-feira', 'tarde', '13:00', '17:30', 'Itaguá', 'porta_a_porta', 'semanal',
      ARRAY['Itagua'], NULL, -23.4525::double precision, -45.0645::double precision, 60),
    ('Quarta-feira', 'tarde', '13:00', '17:30', 'Barra da Lagoa', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Barra da Lagoa'], NULL, -23.4435::double precision, -45.0660::double precision, 70),
    ('Quarta-feira', 'tarde', '13:00', '17:30', 'Parque Guarani', 'porta_a_porta', 'semanal',
      ARRAY['Guarani','Pq Guarani','Pq. Guarani'], NULL, -23.4410::double precision, -45.0735::double precision, 80),
    ('Quarta-feira', 'tarde', '13:00', '17:30', 'Parque Vivamar', 'porta_a_porta', 'semanal',
      ARRAY['Vivamar','Pq Vivamar','Pq. Vivamar'], NULL, -23.4288::double precision, -45.0805::double precision, 90),

    -- QUINTA-FEIRA · MANHÃ (08:00)
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Estufa I', 'porta_a_porta', 'semanal',
      ARRAY['Estufa 1'], NULL, -23.4475::double precision, -45.0755::double precision, 10),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Estufa II', 'porta_a_porta', 'semanal',
      ARRAY['Estufa 2'], NULL, -23.4520::double precision, -45.0785::double precision, 20),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'PEV Praia Dura', 'pev', 'semanal',
      ARRAY['Praia Dura'], NULL, -23.4955::double precision, -45.1680::double precision, 30),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'PEV PVSul', 'pev', 'semanal',
      ARRAY['PVSul','PV Sul','Praia Vermelha do Sul','Vermelha do Sul'], NULL, -23.5085::double precision, -45.1745::double precision, 40),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Santa Rita', 'ponto_coleta', 'semanal',
      ARRAY['Praia de Santa Rita','Ponto Santa Rita'], NULL, -23.4990::double precision, -45.0985::double precision, 50),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Perequê Mirim', 'ponto_coleta', 'semanal',
      ARRAY['Pereque Mirim','Perequê-Mirim','Pereque-Mirim'], NULL, -23.4945::double precision, -45.1060::double precision, 60),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Saco da Ribeira', 'ponto_coleta', 'semanal',
      ARRAY['Ribeira','Ponto Saco da Ribeira'], NULL, -23.5030::double precision, -45.1180::double precision, 70),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Lázaro', 'ponto_coleta', 'semanal',
      ARRAY['Lazaro','Praia do Lazaro','Praia do Lázaro'], NULL, -23.5065::double precision, -45.1345::double precision, 80),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Enseada', 'ponto_coleta', 'semanal',
      ARRAY['Praia da Enseada'], NULL, -23.4950::double precision, -45.0910::double precision, 90),
    ('Quinta-feira', 'manha', '08:00', '12:00', 'Toninhas (Ponto de Coleta)', 'ponto_coleta', 'semanal',
      ARRAY['Ponto de Coleta Toninhas','Praia das Toninhas','Toninhas'], NULL, -23.4895::double precision, -45.0760::double precision, 100),

    -- QUINTA-FEIRA · TARDE (13:00)
    ('Quinta-feira', 'tarde', '13:00', '17:30', 'Estufa II', 'porta_a_porta', 'semanal',
      ARRAY['Estufa 2'], NULL, -23.4520::double precision, -45.0785::double precision, 110),
    ('Quinta-feira', 'tarde', '13:00', '17:30', 'Soares Ipiranguinha', 'ponto_coleta', 'semanal',
      ARRAY['Soares','Mercado Soares Ipiranguinha'], NULL, -23.4370::double precision, -45.1075::double precision, 120),
    ('Quinta-feira', 'tarde', '13:00', '17:30', 'Coletas pontuais', 'coleta_pontual', 'semanal',
      ARRAY['Coleta pontual','Agendamento'], NULL, NULL::double precision, NULL::double precision, 130),

    -- SEXTA-FEIRA · MANHÃ (08:00)
    ('Sexta-feira', 'manha', '08:00', '12:00', 'Ilha dos Pescadores', 'porta_a_porta', 'semanal',
      ARRAY['Ilha Pescadores'], NULL, -23.4280::double precision, -45.0680::double precision, 10),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'Centro', 'porta_a_porta', 'semanal',
      ARRAY['Centro Ubatuba'], NULL, -23.4335::double precision, -45.0710::double precision, 20),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'Umuarama', 'porta_a_porta', 'semanal',
      ARRAY['Bairro Umuarama'], NULL, -23.4360::double precision, -45.0645::double precision, 30),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'Santa Casa e Escolas', 'ponto_coleta', 'semanal',
      ARRAY['Santa Casa','Escolas'], NULL, -23.4342::double precision, -45.0738::double precision, 40),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'PEV Félix', 'pev', 'semanal',
      ARRAY['PEV Felix','Felix','Félix','Praia do Felix','Praia do Félix'], NULL, -23.3865::double precision, -44.9715::double precision, 50),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'PEV Quilombo Itamambuca', 'pev', 'semanal',
      ARRAY['PEV Quilombo Itamb.','Quilombo Itamb.','Quilombo Itamambuca','Itamambuca','Praia de Itamambuca'], NULL, -23.3970::double precision, -45.0085::double precision, 60),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'PEV Almada', 'pev', 'quinzenal',
      ARRAY['Almada','Praia da Almada','PEV Almada 15x15'], '15x15 dias', -23.3535::double precision, -44.8925::double precision, 70),
    ('Sexta-feira', 'manha', '08:00', '12:00', 'Pão de Açúcar', 'ponto_coleta', 'semanal',
      ARRAY['Pao de Acucar','Supermercado Pao de Acucar'], NULL, -23.4401::double precision, -45.0706::double precision, 80),

    -- SEXTA-FEIRA · TARDE (13:00)
    ('Sexta-feira', 'tarde', '13:00', '17:30', 'Centro', 'porta_a_porta', 'semanal',
      ARRAY['Centro Ubatuba'], NULL, -23.4335::double precision, -45.0710::double precision, 90),
    ('Sexta-feira', 'tarde', '13:00', '17:30', 'Silop', 'porta_a_porta', 'semanal',
      ARRAY['Jardim Silop','Vila Silop','Loteamento Silop'], NULL, -23.4382::double precision, -45.0752::double precision, 100),
    ('Sexta-feira', 'tarde', '13:00', '17:30', 'Sumaré (ao lado Silop)', 'porta_a_porta', 'semanal',
      ARRAY['Sumare','Sumaré','Sumare Silop','Sumaré ao lado Silop'], 'ao lado Silop', -23.4388::double precision, -45.0760::double precision, 110),
    ('Sexta-feira', 'tarde', '13:00', '17:30', 'Ressaca', 'porta_a_porta', 'semanal',
      ARRAY['Bairro da Ressaca'], NULL, -23.4325::double precision, -45.0830::double precision, 120)
),
cleaned_legacy AS (
  DELETE FROM public.coco_agenda_bairros t
  WHERE (t.versao_controle IS NULL OR t.versao_controle = '07.2025')
    AND NOT EXISTS (
      SELECT 1 FROM official_rows r
      WHERE lower(btrim(t.dia_semana)) = lower(btrim(r.dia_semana))
        AND lower(btrim(t.turno)) = lower(btrim(r.turno))
        AND lower(btrim(t.bairro_nome)) = lower(btrim(r.bairro_nome))
        AND lower(btrim(t.modalidade)) = lower(btrim(r.modalidade))
    )
  RETURNING t.id
),
updated AS (
  UPDATE public.coco_agenda_bairros t
  SET
    horario_inicio = r.horario_inicio,
    horario_fim = r.horario_fim,
    frequencia = r.frequencia,
    apelidos = r.apelidos,
    referencia_geo = r.referencia_geo,
    lat_ref = r.lat_ref,
    lng_ref = r.lng_ref,
    ordem_rota = r.ordem_rota,
    is_active = true,
    ativo = true,
    versao_controle = '07.2025'
  FROM official_rows r
  WHERE lower(btrim(t.dia_semana)) = lower(btrim(r.dia_semana))
    AND lower(btrim(t.turno)) = lower(btrim(r.turno))
    AND lower(btrim(t.bairro_nome)) = lower(btrim(r.bairro_nome))
    AND lower(btrim(t.modalidade)) = lower(btrim(r.modalidade))
  RETURNING t.id
)
INSERT INTO public.coco_agenda_bairros (
  bairro_nome, dia_semana, turno, horario_inicio, horario_fim, modalidade,
  frequencia, apelidos, referencia_geo, lat_ref, lng_ref, ordem_rota,
  is_active, ativo, versao_controle
)
SELECT
  r.bairro_nome, r.dia_semana, r.turno, r.horario_inicio, r.horario_fim, r.modalidade,
  r.frequencia, r.apelidos, r.referencia_geo, r.lat_ref, r.lng_ref, r.ordem_rota,
  true, true, '07.2025'
FROM official_rows r
WHERE NOT EXISTS (
  SELECT 1 FROM public.coco_agenda_bairros t
  WHERE lower(btrim(t.dia_semana)) = lower(btrim(r.dia_semana))
    AND lower(btrim(t.turno)) = lower(btrim(r.turno))
    AND lower(btrim(t.bairro_nome)) = lower(btrim(r.bairro_nome))
    AND lower(btrim(t.modalidade)) = lower(btrim(r.modalidade))
);

ALTER TABLE public.coco_agenda_bairros
  ALTER COLUMN versao_controle SET DEFAULT '07.2025';

NOTIFY pgrst, 'reload schema';
