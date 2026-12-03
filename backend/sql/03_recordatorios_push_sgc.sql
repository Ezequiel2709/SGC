-- SGC · Recordatorios de clases y suscripciones Web Push.
-- Ejecutar UNA VEZ sobre la misma base PostgreSQL usada por backend/.env.
-- No altera tablas existentes de horarios ni asistencias.

BEGIN;

CREATE TABLE IF NOT EXISTS public.sgc_recordatorios_clase (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  perfil_docente_id BIGINT NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  horario_id BIGINT NOT NULL REFERENCES public.horarios_clase(id) ON DELETE CASCADE,
  fecha_clase DATE NOT NULL,
  tipo VARCHAR(24) NOT NULL CHECK (tipo IN ('proxima_clase','ultimo_aviso')),
  titulo VARCHAR(160) NOT NULL,
  mensaje VARCHAR(550) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  leido_en TIMESTAMPTZ,
  CONSTRAINT uq_sgc_recordatorio_clase UNIQUE
    (perfil_docente_id, horario_id, fecha_clase, tipo)
);

CREATE INDEX IF NOT EXISTS idx_sgc_recordatorios_docente
  ON public.sgc_recordatorios_clase (perfil_docente_id, creado_en DESC);

CREATE TABLE IF NOT EXISTS public.sgc_suscripciones_push (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  perfil_docente_id BIGINT NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sgc_suscripciones_docente
  ON public.sgc_suscripciones_push (perfil_docente_id);

CREATE TABLE IF NOT EXISTS public.sgc_envios_push (
  recordatorio_id BIGINT NOT NULL REFERENCES public.sgc_recordatorios_clase(id) ON DELETE CASCADE,
  suscripcion_id BIGINT NOT NULL REFERENCES public.sgc_suscripciones_push(id) ON DELETE CASCADE,
  intentos SMALLINT NOT NULL DEFAULT 0,
  proximo_intento TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviado_en TIMESTAMPTZ,
  ultimo_error TEXT,
  PRIMARY KEY (recordatorio_id, suscripcion_id)
);

CREATE INDEX IF NOT EXISTS idx_sgc_envios_pendientes
  ON public.sgc_envios_push (proximo_intento)
  WHERE enviado_en IS NULL;

COMMIT;
