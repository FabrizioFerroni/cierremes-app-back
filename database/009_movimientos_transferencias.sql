-- ============================================================================
-- CierreMes / cierremes-app-back — 009_movimientos_transferencias.sql
-- FR-03 / FR-05 (opción A): marcar movimientos que son transferencias.
-- Aditiva e idempotente. Depende de 008 (contraparte).
--
-- Agrega movimientos.transferencia_tipo varchar(8) NULL:
--   NULL      -> movimiento común (no es transferencia)
--   'interna' -> pata de transferencia entre cuentas propias
--   'externa' -> transferencia a un tercero (egreso con contraparte)
--
-- Reglas de coherencia (mínimas, las que puede garantizar una sola pata):
--   - 'externa' solo con tipo = 'Egreso' y contraparte no vacía.
--   - 'interna' con tipo = 'Egreso' (pata que sale) o 'Ingreso' (pata que
--     entra). Más adelante FR-05 las agrupa de a dos.
--   - NULL: cualquier tipo, sin restricción extra.
--
-- Neto (lo calcula la API/reportes, no lo impone la base):
--   neto = SUM(CASE tipo WHEN 'Ingreso' THEN importe ELSE -importe END)
--          sobre estado = 1 AND deleted_at IS NULL
--          AND transferencia_tipo IS DISTINCT FROM 'interna'
--   Con las dos patas de una interna presentes, el neto no cambia; la externa
--   entra como egreso por su tipo. La 009 NO fuerza que la interna tenga dos
--   patas ni que sean la misma persona/monto: eso necesita un id de grupo que
--   definirá FR-05.
-- ============================================================================

BEGIN;

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS transferencia_tipo varchar(8);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_transferencia_tipo'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_transferencia_tipo
      CHECK (transferencia_tipo IS NULL
             OR transferencia_tipo IN ('interna', 'externa'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_transferencia_coherente'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_transferencia_coherente
      CHECK (
        transferencia_tipo IS NULL
        -- Un valor inválido lo rechaza ck_mov_transferencia_tipo; acá se deja
        -- pasar para que el error nombre la restricción correcta.
        OR transferencia_tipo NOT IN ('interna', 'externa')
        OR (transferencia_tipo = 'externa' AND tipo = 'Egreso')
        OR (transferencia_tipo = 'interna' AND tipo IN ('Egreso', 'Ingreso'))
      );
  END IF;
END $$;

-- Cierra la regla de FR-03 que quedó pendiente en 008: la transferencia
-- externa exige contraparte (AC-03.7 / AC-05.6).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_transferencia_externa_contraparte'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_transferencia_externa_contraparte
      CHECK (
        transferencia_tipo IS DISTINCT FROM 'externa'
        OR (contraparte IS NOT NULL AND btrim(contraparte) <> '')
      );
  END IF;
END $$;

COMMIT;
