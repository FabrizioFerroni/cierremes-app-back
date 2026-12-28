-- ============================================================================
-- CierreMes / cierremes-app-back — FR-12 bloqueo temporal de login
-- Migración prevista: 018 (siguiente a 017_fr12_configuracion_inicial.sql).
-- Issue #31. Requisito: requisitos-finanzas.md, FR-12 y AC-12.3.
-- Aditiva e idempotente. Sobre 001..017; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   usuarios.intentos_fallidos integer NOT NULL DEFAULT 0
--     Contador de intentos fallidos consecutivos de login. Los usuarios
--     existentes y los nuevos arrancan en 0.
--   usuarios.bloqueado_hasta timestamptz NULL
--     Instante hasta el cual el login está bloqueado; NULL = sin bloqueo.
--   La API (FR-12) suma un intento fallido, fija bloqueado_hasta al llegar
--   al máximo configurable (5 por defecto) y reinicia ambos en un login
--   correcto. Esta migración no crea triggers ni modifica filas.
-- ============================================================================

BEGIN;

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS intentos_fallidos integer NOT NULL DEFAULT 0;

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS bloqueado_hasta timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS CO
    WHERE CO.conname = 'ck_usuarios_intentos_fallidos'
      AND CO.conrelid = 'usuarios'::REGCLASS
  ) THEN
    ALTER TABLE usuarios
      ADD CONSTRAINT ck_usuarios_intentos_fallidos
      CHECK (intentos_fallidos >= 0);
  END IF;
END $$;

COMMENT ON COLUMN usuarios.intentos_fallidos IS
  'Intentos fallidos consecutivos de login (FR-12); un login correcto lo reinicia a 0';

COMMENT ON COLUMN usuarios.bloqueado_hasta IS
  'Hasta cuándo el login está bloqueado (FR-12); NULL = sin bloqueo';

COMMIT;
