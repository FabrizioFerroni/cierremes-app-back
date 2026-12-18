-- ============================================================================
-- CierreMes / cierremes-app-back — 005_cuentas_borrado_carrera.sql
-- Issue #32 — cierra la carrera entre comprobar movimientos y borrar la cuenta.
-- Aditiva sobre 004. Idempotente. PostgreSQL 14+/15+.
--
-- Escenario que cierra:
--   1. la API comprueba que la cuenta no tiene movimientos;
--   2. otra transacción inserta un movimiento en esa cuenta;
--   3. la API borra (soft delete) la cuenta: el movimiento queda apuntando a
--      una cuenta borrada.
--
-- Regla doble:
--   - movimientos: rechaza insertar o mover un movimiento hacia una cuenta
--     con deleted_at NOT NULL.
--   - cuentas: al pasar deleted_at de NULL a un valor, vuelve a contar los
--     movimientos DESPUÉS de bloquear la fila. Si la comprobación de la API
--     quedó vieja, la base la corrige.
--
-- Ambas reglas toman el mismo bloqueo (FOR NO KEY UPDATE) sobre la fila de la
-- cuenta, así que se serializan: en cualquier orden, una de las dos falla con
-- un error claro en vez de dejar datos huérfanos.
--
-- Códigos de error para la API (SQLSTATE personalizados):
--   CM001 -> el movimiento apunta a una cuenta borrada (409)
--   CM002 -> la cuenta tiene movimientos y no se puede borrar (409)
--
-- Nota: "tiene movimientos" cuenta también los movimientos con deleted_at,
-- igual que CuentaRepository.tieneMovimientos hoy. Si el producto decide que
-- los movimientos ya borrados no bloquean, cambiar el EXISTS en los dos
-- lugares (trigger y consulta de la API).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Un movimiento no puede nacer ni mudarse a una cuenta borrada.
--    El bloqueo se toma en orden de id cuando cambia de cuenta, para no
--    chocar con trg_movimientos_saldo, que también bloquea origen y destino
--    en orden de id.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_cuenta_no_borrada()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_deleted_at timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.cuenta_id IS DISTINCT FROM OLD.cuenta_id THEN
    PERFORM 1 FROM cuentas
      WHERE id IN (OLD.cuenta_id, NEW.cuenta_id)
      ORDER BY id
      FOR NO KEY UPDATE;
  ELSE
    PERFORM 1 FROM cuentas
      WHERE id = NEW.cuenta_id
      FOR NO KEY UPDATE;
  END IF;

  SELECT c.deleted_at INTO v_deleted_at
    FROM cuentas c
   WHERE c.id = NEW.cuenta_id;

  -- Si la cuenta no existe, deja pasar: la FK lanza 23503, que es el error
  -- correcto y ya conocido por la API.
  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION
      'La cuenta está eliminada: no se pueden crear ni mover movimientos a ella'
      USING ERRCODE = 'CM001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_cuenta_no_borrada ON movimientos;
CREATE TRIGGER trg_movimientos_cuenta_no_borrada
BEFORE INSERT OR UPDATE OF cuenta_id ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_cuenta_no_borrada();

-- ---------------------------------------------------------------------------
-- 2. Soft delete de cuenta: revalidar movimientos con la fila ya bloqueada.
--    El UPDATE de deleted_at toma FOR NO KEY UPDATE; el trigger BEFORE corre
--    después de ese bloqueo, así que ve lo que confirmaron las transacciones
--    que insertaban movimientos.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_cuentas_no_borrar_con_movimientos()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL
     AND OLD.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM movimientos m WHERE m.cuenta_id = NEW.id) THEN
    RAISE EXCEPTION
      'La cuenta tiene movimientos: no se puede eliminar, solo archivar'
      USING ERRCODE = 'CM002';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuentas_no_borrar_con_movimientos ON cuentas;
CREATE TRIGGER trg_cuentas_no_borrar_con_movimientos
BEFORE UPDATE OF deleted_at ON cuentas
FOR EACH ROW EXECUTE FUNCTION trg_cuentas_no_borrar_con_movimientos();

COMMIT;
