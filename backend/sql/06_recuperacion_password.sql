-- SGC | Migración 06: tokens temporales para recuperar contraseñas.
-- Ejecutar en la base del SGC antes de activar las rutas.
-- No almacena tokens en texto claro ni modifica contraseñas existentes.
BEGIN;
CREATE TABLE IF NOT EXISTS public.sgc_password_resets (
  perfil_id BIGINT PRIMARY KEY REFERENCES public.perfiles(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sgc_password_resets_expira
  ON public.sgc_password_resets(expires_at);
COMMIT;
