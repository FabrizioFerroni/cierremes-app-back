-- ============================================================================
-- CierreMes / cierremes-app-back — FR-16 Ajustes de saldo
-- Migración 020: triggers de saldo por sentencia (rendimiento de carga masiva).
-- Issue #39. Va después de 019_fr16_ajustes_saldo.sql; no la edita.
-- Aditiva e idempotente. No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Problema:
--   019 dejó recalcular_saldo_cuenta() leyendo vw_movimientos_saldo y el
--   trigger de movimientos seguía siendo POR FILA. Un INSERT ... SELECT de
--   5.000 movimientos en una cuenta ejecutaba 5.000 veces la suma completa de
--   la vista (O(n²) y decenas de segundos o minutos).
--
-- Solución:
--   1. recalcular_saldos_cuentas(uuid[]) bloquea las cuentas afectadas en
--      orden fijo (evita interbloqueos) y recalcula cada una UNA vez leyendo
--      vw_movimientos_saldo. La vista conserva exactamente su contrato.
--      recalcular_saldo_cuenta(uuid) se mantiene como wrapper para
--      trg_cuentas_saldo_inicial y la API.
--   2. Los triggers de saldo de movimientos y ajustes_saldo pasan a ser
--      AFTER ... FOR EACH STATEMENT con tablas de transición (OLD/NEW TABLE):
--      una sentencia con miles de filas recalcula una sola vez las cuentas
--      afectadas. Se eliminan el trigger por fila de 001
--      (trg_movimientos_saldo) y el de 019
--      (trg_ajustes_saldo_recalcular).
--   3. El resto de 019 queda igual: tabla ajustes_saldo, restricciones,
--      vistas, triggers de validación y reglas de cuentas.
--
-- Medición de referencia en PostgreSQL temporal (INSERT de 5.000 movimientos
-- en una cuenta): 14.387 ms antes de esta migración y 760 ms con ella; el
-- saldo final queda igual (saldo_inicial - 50.000) y los tests de saldo,
-- concurrencia, transferencias, presupuestos y recurrentes siguen pasando.
-- Verificado también sobre una base con 019 aplicada: db:migrate aplica solo
-- esta 020 y deja la base al día.
--
-- Fuera de esta migración: API de ajustes, DTO y resumen mensual (FR-16
-- backend), ya implementados en la rama feat/ajustes-saldo-39.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Recálculo por lote de cuentas desde la vista única
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recalcular_saldos_cuentas(p_cuentas uuid[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuenta uuid;
BEGIN
  IF p_cuentas IS NULL OR COALESCE(array_length(p_cuentas, 1), 0) = 0 THEN
    RETURN;
  END IF;

  -- Bloquea todas las cuentas afectadas en orden fijo: así el UPDATE siguiente
  -- toma una foto nueva y una transacción concurrente espera y ve lo confirmado,
  -- sin pisar el saldo ni interbloquearse con otra que toque las mismas cuentas.
  PERFORM 1
    FROM cuentas
   WHERE id = ANY(p_cuentas)
   ORDER BY id
   FOR NO KEY UPDATE;

  FOR v_cuenta IN
    SELECT DISTINCT C.id
      FROM cuentas AS C
     WHERE C.id = ANY(p_cuentas)
     ORDER BY C.id
  LOOP
    UPDATE cuentas c
       SET saldo = c.saldo_inicial + COALESCE((
             SELECT SUM(MS.importe_firmado)
               FROM vw_movimientos_saldo AS MS
              WHERE MS.cuenta_id = c.id
                AND MS.estado = 1
                AND MS.deleted_at IS NULL
           ), 0),
           updated_at = now()
     WHERE c.id = v_cuenta;
  END LOOP;
END;
$$;

-- Se conserva la firma de una cuenta: la usan trg_cuentas_saldo_inicial y la API.
CREATE OR REPLACE FUNCTION recalcular_saldo_cuenta(p_cuenta_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM recalcular_saldos_cuentas(ARRAY[p_cuenta_id]::uuid[]);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Triggers de saldo por sentencia para movimientos
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_saldo_ins()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM nuevos
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION trg_movimientos_saldo_upd()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM (
      SELECT cuenta_id FROM viejos
      UNION
      SELECT cuenta_id FROM nuevos
    ) AS afectadas
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION trg_movimientos_saldo_del()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM viejos
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

-- Reemplaza el trigger por fila de 001. Con una fila el resultado es el mismo;
-- con miles evita repetir la suma completa por cada movimiento.
DROP TRIGGER IF EXISTS trg_movimientos_saldo ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_ins ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_upd ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_del ON movimientos;
DROP FUNCTION IF EXISTS trg_movimientos_saldo();

CREATE TRIGGER trg_movimientos_saldo_ins
AFTER INSERT ON movimientos
REFERENCING NEW TABLE AS nuevos
FOR EACH STATEMENT EXECUTE FUNCTION trg_movimientos_saldo_ins();

CREATE TRIGGER trg_movimientos_saldo_upd
AFTER UPDATE ON movimientos
REFERENCING OLD TABLE AS viejos NEW TABLE AS nuevos
FOR EACH STATEMENT EXECUTE FUNCTION trg_movimientos_saldo_upd();

CREATE TRIGGER trg_movimientos_saldo_del
AFTER DELETE ON movimientos
REFERENCING OLD TABLE AS viejos
FOR EACH STATEMENT EXECUTE FUNCTION trg_movimientos_saldo_del();

-- ---------------------------------------------------------------------------
-- 3. Triggers de saldo por sentencia para ajustes_saldo
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_ajustes_saldo_ins()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM nuevos
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION trg_ajustes_saldo_upd()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM (
      SELECT cuenta_id FROM viejos
      UNION
      SELECT cuenta_id FROM nuevos
    ) AS afectadas
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION trg_ajustes_saldo_del()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuentas uuid[];
BEGIN
  SELECT array_agg(DISTINCT cuenta_id)
    INTO v_cuentas
    FROM viejos
   WHERE cuenta_id IS NOT NULL;
  PERFORM recalcular_saldos_cuentas(v_cuentas);
  RETURN NULL;
END;
$$;

-- Reemplaza el trigger por fila de 019.
DROP TRIGGER IF EXISTS trg_ajustes_saldo_recalcular ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_ins ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_upd ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_del ON ajustes_saldo;
DROP FUNCTION IF EXISTS trg_ajustes_saldo_recalcular();

CREATE TRIGGER trg_ajustes_saldo_ins
AFTER INSERT ON ajustes_saldo
REFERENCING NEW TABLE AS nuevos
FOR EACH STATEMENT EXECUTE FUNCTION trg_ajustes_saldo_ins();

CREATE TRIGGER trg_ajustes_saldo_upd
AFTER UPDATE ON ajustes_saldo
REFERENCING OLD TABLE AS viejos NEW TABLE AS nuevos
FOR EACH STATEMENT EXECUTE FUNCTION trg_ajustes_saldo_upd();

CREATE TRIGGER trg_ajustes_saldo_del
AFTER DELETE ON ajustes_saldo
REFERENCING OLD TABLE AS viejos
FOR EACH STATEMENT EXECUTE FUNCTION trg_ajustes_saldo_del();

-- ---------------------------------------------------------------------------
-- 4. Permisos de runtime para las funciones nuevas
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION recalcular_saldos_cuentas(uuid[]) TO cierremes_app;
GRANT EXECUTE ON FUNCTION recalcular_saldo_cuenta(uuid) TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_movimientos_saldo_ins() TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_movimientos_saldo_upd() TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_movimientos_saldo_del() TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_ajustes_saldo_ins() TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_ajustes_saldo_upd() TO cierremes_app;
GRANT EXECUTE ON FUNCTION trg_ajustes_saldo_del() TO cierremes_app;

COMMIT;
