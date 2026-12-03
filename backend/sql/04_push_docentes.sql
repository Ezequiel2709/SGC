-- SGC: notificaciones push para docentes (migración aditiva, ejecutar una vez).
-- No modifica los registros de asistencia ni los horarios existentes.
BEGIN;

CREATE TABLE IF NOT EXISTS public.docente_push_suscripciones (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  perfil_id BIGINT NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (char_length(endpoint) BETWEEN 20 AND 2048),
  p256dh TEXT NOT NULL CHECK (char_length(p256dh) BETWEEN 20 AND 500),
  auth TEXT NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 500),
  fecha_alta TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT (now() AT TIME ZONE 'America/La_Paz'),
  fecha_actualizacion TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT (now() AT TIME ZONE 'America/La_Paz')
);
CREATE INDEX IF NOT EXISTS idx_push_docente_perfil
  ON public.docente_push_suscripciones(perfil_id);

-- Cada recordatorio es por clase, fecha, dispositivo y tipo.
-- Se usa para evitar duplicados aunque existan múltiples instancias del backend.
CREATE TABLE IF NOT EXISTS public.docente_push_envios (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  suscripcion_id BIGINT NOT NULL REFERENCES public.docente_push_suscripciones(id) ON DELETE CASCADE,
  horario_id BIGINT NOT NULL REFERENCES public.horarios_clase(id) ON DELETE CASCADE,
  fecha_clase DATE NOT NULL,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('previo', 'cierre')),
  enviado_en TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT (now() AT TIME ZONE 'America/La_Paz'),
  CONSTRAINT uq_push_recordatorio UNIQUE (suscripcion_id, horario_id, fecha_clase, tipo)
);
CREATE INDEX IF NOT EXISTS idx_push_envios_fecha
  ON public.docente_push_envios(fecha_clase);

COMMIT;
