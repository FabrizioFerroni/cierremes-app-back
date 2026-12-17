-- ============================================================================
-- CierreMes / cierremes-app-back — 004_cuentas_fr01.sql
-- Issue #32 — FR-01 Cuentas (AC-01.1 a 01.7), sobre el esquema de 001_init.sql
-- PostgreSQL 14+ / 15+. Idempotente: se puede correr dos veces sin error.
--
-- Qué agrega:
--   1. cuentas.color
--   2. cuentas.archivada_en (archivado != soft delete deleted_at)
--   3. cuentas.limite_credito (AC-01.7)
--   4. tipos de cuenta nuevos: 'Tarjeta de crédito' / 'Tarjeta de débito'
--   5. trigger de moneda inmutable con movimientos (AC-01.6)
--
-- No toca nombres ni columnas que consume Angular. No activa RLS.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1-3. Columnas nuevas
-- ---------------------------------------------------------------------------
ALTER TABLE cuentas ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE cuentas ADD COLUMN IF NOT EXISTS archivada_en timestamptz;
ALTER TABLE cuentas ADD COLUMN IF NOT EXISTS limite_credito numeric(18,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_cuentas_limite_credito'
       AND conrelid = 'cuentas'::regclass
  ) THEN
    ALTER TABLE cuentas
      ADD CONSTRAINT ck_cuentas_limite_credito
      CHECK (limite_credito IS NULL OR limite_credito > 0);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Tipos de cuenta
--    Los 'Tarjetas' existentes se migran a 'Tarjeta de crédito'. En dev/stage
--    son datos de prueba y el vocabulario nuevo es el del DER 2.3. Si hubiera
--    que distinguir débito, se corrige la fila puntual antes de correr esto.
--    'Tarjetas' deja de ser válido: evita que la API siga escribiendo el valor
--    viejo y mantiene un solo vocabulario.
-- ---------------------------------------------------------------------------
UPDATE cuentas
   SET tipo = 'Tarjeta de crédito',
       updated_at = now()
 WHERE tipo = 'Tarjetas';

ALTER TABLE cuentas DROP CONSTRAINT IF EXISTS ck_cuentas_tipo;
ALTER TABLE cuentas
  ADD CONSTRAINT ck_cuentas_tipo CHECK (tipo IN (
    'Efectivo', 'Cuenta Bancaria', 'Tarjeta de crédito',
    'Tarjeta de débito', 'Billetera virtual'
  ));

-- ---------------------------------------------------------------------------
-- Índice de selectores: cuentas activas (no archivadas, no borradas).
-- El único de nombre (usuario_id, lower(nombre)) NO se toca: sigue aplicando
-- a cuentas archivadas (DER 2.3, AC-01.1).
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS ix_cuentas_usuario_activas
  ON cuentas (usuario_id)
  WHERE deleted_at IS NULL AND archivada_en IS NULL;

-- ---------------------------------------------------------------------------
-- 5. AC-01.6: moneda inmutable si la cuenta tiene movimientos.
--    Cuenta los movimientos aunque estén soft-deleted: el historial los
--    conserva y cambiar la moneda los reinterpretaría.
--    La API igual debe validar para dar el mensaje; esto es la red de
--    seguridad a nivel de base.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_cuentas_moneda_inmutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.moneda IS DISTINCT FROM OLD.moneda
     AND EXISTS (SELECT 1 FROM movimientos m WHERE m.cuenta_id = OLD.id) THEN
    RAISE EXCEPTION
      'No se puede cambiar la moneda de una cuenta con movimientos; creá otra cuenta'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuentas_moneda_inmutable ON cuentas;
CREATE TRIGGER trg_cuentas_moneda_inmutable
BEFORE UPDATE OF moneda ON cuentas
FOR EACH ROW EXECUTE FUNCTION trg_cuentas_moneda_inmutable();

-- ---------------------------------------------------------------------------
-- Borrado físico con movimientos: NO hace falta trigger.
-- fk_mov_cuenta (cuenta_id, usuario_id) REFERENCES cuentas ... ON DELETE
-- RESTRICT ya lo impide, también con movimientos soft-deleted. La API debe
-- capturar el 23503 y ofrecer archivar (AC-01.4).
-- ---------------------------------------------------------------------------

COMMIT;
