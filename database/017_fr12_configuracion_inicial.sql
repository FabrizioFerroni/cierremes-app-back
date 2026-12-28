-- ============================================================================
-- CierreMes / cierremes-app-back — FR-12 configuración inicial
-- Migración prevista: 017 (siguiente a 016_fr11_borrado_cuenta_categorias_sistema.sql).
-- Issue #31. Requisito: requisitos-finanzas.md, FR-12 (AC-12.6 y AC-12.7).
-- Aditiva e idempotente. Sobre 001..016; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   usuarios.configuracion_inicial_at timestamptz NULL
--     NULL      -> la configuración inicial está pendiente.
--     con fecha -> el usuario ya completó la primera configuración.
--   La columna nace NULL para los usuarios nuevos (incluidos los de pruebas).
--   En la primera aplicación se hace un backfill único de los usuarios que
--   ya existían y tenían al menos una cuenta o estaban activos (verificados
--   y, por lo tanto, habilitados para iniciar sesión): se les asigna
--   created_at para que no vean el onboarding. Re-aplicar la migración no
--   vuelve a tocar filas nuevas que sigan pendientes.
--
--   Nota: el modelo actual no guarda un último inicio de sesión; active = TRUE
--   es la única señal disponible de una cuenta ya verificada y usable.
--
-- Fuera de esta migración:
--   - Endpoint y lógica del onboarding (backend FR-12).
--   - Registro de la fecha al completar la configuración (lo hace el backend).
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns AS CO
    WHERE CO.table_schema = 'public'
      AND CO.table_name = 'usuarios'
      AND CO.column_name = 'configuracion_inicial_at'
  ) THEN
    ALTER TABLE usuarios
      ADD COLUMN configuracion_inicial_at timestamptz;

    UPDATE usuarios AS US
    SET configuracion_inicial_at = COALESCE(US.created_at, now())
    WHERE US.active = TRUE
       OR EXISTS (
         SELECT 1
         FROM cuentas AS CU
         WHERE CU.usuario_id = US.id
       );
  END IF;
END $$;

COMMENT ON COLUMN usuarios.configuracion_inicial_at IS
  'Momento en el que el usuario completó la configuración inicial (FR-12); NULL = pendiente';

COMMIT;
