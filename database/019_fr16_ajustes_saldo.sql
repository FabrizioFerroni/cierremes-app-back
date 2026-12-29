-- ============================================================================
-- CierreMes / cierremes-app-back — FR-16 Ajustes de saldo
-- Migración prevista: 019 (siguiente a 018_fr12_bloqueo_login.sql).
-- Issue #39. Requisito: requisitos-finanzas.md, FR-16 (AC-16.1 a AC-16.5).
-- Aditiva e idempotente. Sobre 001..018; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   1. ajustes_saldo: tabla propia para corregir el saldo de una cuenta sin
--      falsear ingresos ni egresos. Guarda usuario_id, cuenta_id, importe
--      siempre positivo, direccion ('aumentar' | 'disminuir'), fecha, motivo
--      obligatorio no vacío, nota opcional y marcas de auditoría/borrado
--      lógico (created_at, updated_at, deleted_at). La FK compuesta
--      (cuenta_id, usuario_id) impide que un ajuste apunte a la cuenta de
--      otro usuario.
--   2. vw_movimientos_saldo: ÚNICA fuente del saldo, el historial y los
--      reportes. Une movimientos y ajustes_saldo con columnas comunes:
--        - origen: 'movimiento' | 'ajuste'
--        - tipo: 'Ingreso' | 'Egreso' | 'Ajuste'
--        - direccion: 'aumentar' | 'disminuir' (para todos; un Ingreso
--          aumenta y un Egreso disminuye)
--        - importe: siempre positivo
--        - importe_firmado: +importe si aumenta, -importe si disminuye
--        - estado: el del movimiento; un ajuste siempre es 1 (Pagado)
--        - categoria_id: NULL en ajustes (no consume presupuesto ni aparece
--          en reportes por categoría)
--        - concepto: el del movimiento o el motivo del ajuste; motivo solo
--          se completa en ajustes
--        - moneda: la del movimiento o la de la cuenta en un ajuste
--        - usuario_nombre y cuenta_nombre para historial/exportación
--      Los ajustes se aplican de inmediato: no existe estado Pendiente.
--   3. recalcular_saldo_cuenta() ahora suma importe_firmado de
--      vw_movimientos_saldo (estado = 1 y deleted_at IS NULL). El caché
--      cuentas.saldo incluye ambos orígenes y se mantiene con triggers POR
--      SENTENCIA en movimientos y ajustes_saldo (tablas de transición): una
--      carga masiva recalcula una sola vez las cuentas afectadas, no una vez
--      por fila (evita el costo O(n²) en el INSERT ... SELECT de 5.000 filas).
--   4. vw_movimientos_periodo y vw_movimientos_consolidado se recrean a
--      partir de vw_movimientos_saldo para que los reportes y el consolidado
--      multimoneda vean también los ajustes. En consolidado se agregan
--      origen, direccion, motivo, nota, importe_firmado,
--      importe_firmado_base, created_at y updated_at al final; las columnas
--      existentes conservan nombre, orden y tipo. Los ajustes usan la moneda
--      de su cuenta y el TC vigente a su fecha (guardado no aplica porque no
--      tienen TC propio).
--   5. El resumen mensual debe exponer un campo separado "ajustes" (neto con
--      signo de los ajustes pagados del período) distinto de ingresos,
--      egresos y neto. ingresos/egresos/neto se calculan solo con
--      tipo Ingreso/Egreso y excluyendo transferencias internas; los ajustes
--      no alteran esos totales. El saldo final concilia porque los ajustes
--      sí mueven cuentas.saldo y la evolución del patrimonio.
--
-- Validaciones en la base:
--   - importe > 0, direccion válida, motivo no vacío: CHECK (23514).
--   - cuenta inexistente o de otro usuario: FK fk_ajustes_cuenta (23503).
--   - usuario inexistente: FK fk_ajustes_usuario (23503).
--   - cuenta eliminada: CM001 (409), al crear o mudar un ajuste.
--   - cuenta archivada: CM007 (409), al crear o mudar un ajuste. Editar un
--     ajuste de una cuenta que se archivó después sigue permitido.
--   - fecha futura: CM008 (400). Un ajuste se aplica de inmediato, por lo
--     que no admite fechas posteriores a current_date.
--   - una cuenta con ajustes no se puede borrar lógicamente (CM002) ni
--     cambiarle la moneda (23514); tampoco se puede borrar físicamente
--     mientras existan ajustes (ON DELETE RESTRICT).
--   - borrar lógicamente un ajuste (deleted_at) o restaurarlo recalcula el
--     saldo de la cuenta. Un DELETE físico también lo recalcula.
--
-- Fuera de esta migración (API, FR-16 backend):
--   - CRUD de /ajustes y respuestas de texto al editar/borrar, como cuentas.
--   - Listado/historial de cuenta y resumen mensual usando
--     vw_movimientos_saldo / vw_movimientos_periodo; campo "ajustes".
--   - Reportes/tablero: línea separada "Ajustes"; sin presupuesto, sin top
--     de categorías y sin sumarse a ingresos/egresos.
--   - Al borrar definitivamente una cuenta o un usuario, borrar primero sus
--     ajustes_saldo además de movimientos:
--       * CuentaRepository.borrarDefinitivo solo borra movimientos y luego la
--         cuenta; el FK lo bloqueará hasta agregar el borrado de ajustes_saldo.
--       * PerfilRepository.eliminarCuentaDefinitiva lista las tablas a borrar
--         por usuario; agregar ['ajustes_saldo', 'usuario_id'] antes de cuentas.
--     También CuentaRepository.tieneMovimientos debe contar ajustes_saldo
--     para bloquear el cambio de moneda desde la API (la base ya lo impide
--     con 23514).
--   - Filtro de errores: CM001/CM007 -> 409 y CM008 -> 400 ya están
--     reconocidos por errorDeMovimiento; el mensaje de los triggers nuevos
--     conserva los prefijos esperados.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabla de ajustes de saldo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ajustes_saldo (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL,
  cuenta_id   uuid NOT NULL,
  importe     numeric(18,2) NOT NULL,
  direccion   varchar(10) NOT NULL,
  fecha       date NOT NULL,
  motivo      text NOT NULL,
  nota        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,

  CONSTRAINT ck_ajustes_importe
    CHECK (importe > 0),
  CONSTRAINT ck_ajustes_direccion
    CHECK (direccion IN ('aumentar', 'disminuir')),
  CONSTRAINT ck_ajustes_motivo
    CHECK (btrim(motivo) <> ''),
  CONSTRAINT fk_ajustes_usuario
    FOREIGN KEY (usuario_id)
    REFERENCES usuarios (id) ON DELETE RESTRICT,
  -- Integridad de tenant: la cuenta debe existir y ser del mismo usuario.
  CONSTRAINT fk_ajustes_cuenta
    FOREIGN KEY (cuenta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_ajustes_cuenta_fecha
  ON ajustes_saldo (cuenta_id, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_ajustes_usuario_fecha
  ON ajustes_saldo (usuario_id, fecha DESC)
  WHERE deleted_at IS NULL;

COMMENT ON TABLE ajustes_saldo IS
  'Ajustes manuales de saldo (FR-16): no son ingresos ni egresos operativos.';
COMMENT ON COLUMN ajustes_saldo.direccion IS
  'aumentar | disminuir; el importe siempre es positivo.';
COMMENT ON COLUMN ajustes_saldo.motivo IS
  'Motivo obligatorio del ajuste; no puede quedar vacío.';
COMMENT ON COLUMN ajustes_saldo.nota IS
  'Nota opcional del ajuste.';
COMMENT ON COLUMN ajustes_saldo.deleted_at IS
  'Borrado lógico del ajuste; excluido del saldo y del historial activo.';

-- ---------------------------------------------------------------------------
-- 2. Vista única de movimientos + ajustes para saldo, historial y reportes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_movimientos_saldo AS
SELECT
  MO.id,
  'movimiento'::varchar(12) AS origen,
  MO.usuario_id,
  btrim(US.nombre || ' ' || US.apellido)::text AS usuario_nombre,
  MO.cuenta_id,
  CU.nombre::varchar(80) AS cuenta_nombre,
  MO.categoria_id,
  MO.tipo::varchar(10) AS tipo,
  CASE MO.tipo
    WHEN 'Ingreso' THEN 'aumentar'
    ELSE 'disminuir'
  END::varchar(10) AS direccion,
  MO.fecha,
  MO.concepto,
  NULL::text AS motivo,
  MO.nota,
  MO.importe,
  CASE MO.tipo
    WHEN 'Ingreso' THEN MO.importe
    ELSE -MO.importe
  END::numeric(18,2) AS importe_firmado,
  MO.estado,
  MO.moneda,
  MO.contraparte,
  MO.alias_cbu,
  MO.transferencia_tipo,
  MO.transferencia_id,
  MO.tipo_cambio,
  MO.fecha_tipo_cambio,
  MO.moneda_base_tc,
  MO.tipo_cambio_origen,
  MO.created_at,
  MO.updated_at,
  MO.deleted_at
FROM movimientos AS MO
INNER JOIN usuarios AS US ON US.id = MO.usuario_id
INNER JOIN cuentas AS CU ON CU.id = MO.cuenta_id

UNION ALL

SELECT
  AJ.id,
  'ajuste'::varchar(12) AS origen,
  AJ.usuario_id,
  btrim(US.nombre || ' ' || US.apellido)::text AS usuario_nombre,
  AJ.cuenta_id,
  CU.nombre::varchar(80) AS cuenta_nombre,
  NULL::uuid AS categoria_id,
  'Ajuste'::varchar(10) AS tipo,
  AJ.direccion,
  AJ.fecha,
  AJ.motivo AS concepto,
  AJ.motivo,
  AJ.nota,
  AJ.importe,
  CASE AJ.direccion
    WHEN 'aumentar' THEN AJ.importe
    ELSE -AJ.importe
  END::numeric(18,2) AS importe_firmado,
  1::smallint AS estado,
  CU.moneda,
  NULL::text AS contraparte,
  NULL::text AS alias_cbu,
  NULL::varchar(8) AS transferencia_tipo,
  NULL::uuid AS transferencia_id,
  NULL::numeric(18,8) AS tipo_cambio,
  NULL::date AS fecha_tipo_cambio,
  NULL::char(3) AS moneda_base_tc,
  NULL::varchar(8) AS tipo_cambio_origen,
  AJ.created_at,
  AJ.updated_at,
  AJ.deleted_at
FROM ajustes_saldo AS AJ
INNER JOIN usuarios AS US ON US.id = AJ.usuario_id
INNER JOIN cuentas AS CU ON CU.id = AJ.cuenta_id;

COMMENT ON VIEW vw_movimientos_saldo IS
  'Ledger único FR-16: movimientos y ajustes_saldo normalizados; fuente del saldo, historial y reportes.';

-- ---------------------------------------------------------------------------
-- 3. El saldo en caché sale de la vista única
-- ---------------------------------------------------------------------------
-- Bloquea y recalcula una o varias cuentas una sola vez por sentencia. Se usa
-- con las tablas de transición de los triggers de sentencia: una carga masiva
-- de N movimientos no recalcula N veces el saldo (evita O(n²) y el timeout).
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
-- 4. Triggers de saldo y validaciones de ajustes_saldo
--    Los triggers de saldo son POR SENTENCIA con tablas de transición:
--    recalculan una vez las cuentas afectadas (no una vez por fila).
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

-- Reemplaza el trigger por fila de 001: con 1 fila hace el mismo recálculo y
-- con miles evita repetir la suma completa por cada movimiento insertado.
DROP TRIGGER IF EXISTS trg_movimientos_saldo ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_ins ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_upd ON movimientos;
DROP TRIGGER IF EXISTS trg_movimientos_saldo_del ON movimientos;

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

DROP FUNCTION IF EXISTS trg_movimientos_saldo();

-- Ajustes de saldo: mismos triggers de sentencia, sobre su propia tabla.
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

DROP TRIGGER IF EXISTS trg_ajustes_saldo_recalcular ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_ins ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_upd ON ajustes_saldo;
DROP TRIGGER IF EXISTS trg_ajustes_saldo_del ON ajustes_saldo;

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

DROP FUNCTION IF EXISTS trg_ajustes_saldo_recalcular();

-- Misma red de seguridad que 005/008 para movimientos: un ajuste no nace ni
-- se muda a una cuenta eliminada o archivada. Bloquea la cuenta para
-- serializarse con el borrado/archivado concurrente.
CREATE OR REPLACE FUNCTION trg_ajustes_cuenta_activa()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_deleted_at   timestamptz;
  v_archivada_en timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.cuenta_id IS NOT DISTINCT FROM OLD.cuenta_id THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    PERFORM 1 FROM cuentas
      WHERE id IN (OLD.cuenta_id, NEW.cuenta_id)
      ORDER BY id
      FOR NO KEY UPDATE;
  ELSE
    PERFORM 1 FROM cuentas
      WHERE id = NEW.cuenta_id
      FOR NO KEY UPDATE;
  END IF;

  SELECT CU.deleted_at, CU.archivada_en
    INTO v_deleted_at, v_archivada_en
    FROM cuentas AS CU
   WHERE CU.id = NEW.cuenta_id;

  -- Si la cuenta no existe, deja pasar: la FK lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION
      'La cuenta está eliminada: no se pueden crear ni mover ajustes a ella'
      USING ERRCODE = 'CM001';
  END IF;

  IF v_archivada_en IS NOT NULL THEN
    RAISE EXCEPTION
      'La cuenta está archivada: no admite ajustes nuevos'
      USING ERRCODE = 'CM007';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ajustes_cuenta_activa ON ajustes_saldo;
CREATE TRIGGER trg_ajustes_cuenta_activa
BEFORE INSERT OR UPDATE OF cuenta_id ON ajustes_saldo
FOR EACH ROW EXECUTE FUNCTION trg_ajustes_cuenta_activa();

-- Un ajuste se aplica de inmediato: no admite fecha futura (los movimientos
-- solo la admiten en estado Pendiente).
CREATE OR REPLACE FUNCTION trg_ajustes_fecha_no_futura()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.fecha > current_date THEN
    RAISE EXCEPTION
      'La fecha futura no se permite en un ajuste'
      USING ERRCODE = 'CM008';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ajustes_fecha_no_futura ON ajustes_saldo;
CREATE TRIGGER trg_ajustes_fecha_no_futura
BEFORE INSERT OR UPDATE OF fecha ON ajustes_saldo
FOR EACH ROW EXECUTE FUNCTION trg_ajustes_fecha_no_futura();

-- ---------------------------------------------------------------------------
-- 5. Reglas de cuentas que ahora también miran ajustes_saldo
-- ---------------------------------------------------------------------------
-- 5a. Soft delete de cuenta: además de movimientos, bloquea si tiene ajustes.
--     CM002 conserva su código y el filtro de la API su mensaje de cuenta con
--     movimientos.
CREATE OR REPLACE FUNCTION trg_cuentas_no_borrar_con_movimientos()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL
     AND OLD.deleted_at IS NULL
     AND (
       EXISTS (SELECT 1 FROM movimientos m WHERE m.cuenta_id = NEW.id)
       OR EXISTS (SELECT 1 FROM ajustes_saldo a WHERE a.cuenta_id = NEW.id)
     ) THEN
    RAISE EXCEPTION
      'La cuenta tiene movimientos o ajustes: no se puede eliminar, solo archivar'
      USING ERRCODE = 'CM002';
  END IF;
  RETURN NEW;
END;
$$;

-- El trigger de 005 apunta a la función por nombre; se recrea igual para
-- dejar explícita la definición completa.
DROP TRIGGER IF EXISTS trg_cuentas_no_borrar_con_movimientos ON cuentas;
CREATE TRIGGER trg_cuentas_no_borrar_con_movimientos
BEFORE UPDATE OF deleted_at ON cuentas
FOR EACH ROW EXECUTE FUNCTION trg_cuentas_no_borrar_con_movimientos();

-- 5b. La moneda de la cuenta es inmutable si tiene movimientos o ajustes:
--     cambiar la moneda reinterpretaría los importes históricos de ambos.
CREATE OR REPLACE FUNCTION trg_cuentas_moneda_inmutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.moneda IS DISTINCT FROM OLD.moneda
     AND (
       EXISTS (SELECT 1 FROM movimientos m WHERE m.cuenta_id = OLD.id)
       OR EXISTS (SELECT 1 FROM ajustes_saldo a WHERE a.cuenta_id = OLD.id)
     ) THEN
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
-- 6. Vistas existentes derivadas de la vista única
-- ---------------------------------------------------------------------------
-- vw_movimientos_periodo: conserva las 8 columnas originales y agrega las
-- columnas normalizadas al final. Los ajustes quedan en el período que les
-- corresponde según el día de inicio de mes del usuario.
CREATE OR REPLACE VIEW vw_movimientos_periodo AS
SELECT
  MS.id,
  MS.usuario_id,
  MS.fecha,
  MS.deleted_at,
  US.dia_inicio_mes,
  date_trunc('month', inicio_periodo_mes(MS.fecha, US.dia_inicio_mes))::DATE AS mes,
  inicio_periodo_mes(MS.fecha, US.dia_inicio_mes) AS periodo_inicio,
  fin_periodo_mes(MS.fecha, US.dia_inicio_mes) AS periodo_fin,
  MS.origen,
  MS.cuenta_id,
  MS.cuenta_nombre,
  MS.tipo,
  MS.direccion,
  MS.importe,
  MS.importe_firmado,
  MS.estado,
  MS.moneda,
  MS.categoria_id,
  MS.concepto,
  MS.motivo,
  MS.nota,
  MS.transferencia_tipo,
  MS.transferencia_id
FROM vw_movimientos_saldo AS MS
INNER JOIN usuarios AS US ON US.id = MS.usuario_id;

-- vw_movimientos_consolidado: conserva las 21 columnas originales y agrega
-- las columnas de FR-16 al final. Un ajuste se consolida en la moneda de su
-- cuenta con el TC vigente a su fecha (sin TC guardado propio).
CREATE OR REPLACE VIEW vw_movimientos_consolidado AS
WITH movimientos_tc AS (
  SELECT
    MS.id,
    MS.origen,
    MS.usuario_id,
    MS.cuenta_id,
    MS.categoria_id,
    MS.tipo,
    MS.direccion,
    MS.estado,
    MS.fecha,
    MS.concepto,
    MS.motivo,
    MS.nota,
    MS.importe,
    MS.importe_firmado,
    MS.moneda,
    MS.transferencia_tipo,
    MS.transferencia_id,
    MS.deleted_at,
    MS.tipo_cambio AS tipo_cambio_guardado,
    MS.fecha_tipo_cambio,
    MS.moneda_base_tc,
    MS.tipo_cambio_origen,
    MS.created_at,
    MS.updated_at,
    US.moneda_base,
    CASE
      WHEN MS.moneda = US.moneda_base THEN 1::NUMERIC(18,8)
      WHEN MS.tipo_cambio IS NOT NULL AND MS.moneda_base_tc = US.moneda_base THEN MS.tipo_cambio
      ELSE TB.valor
    END AS tc_aplicado
  FROM vw_movimientos_saldo AS MS
  INNER JOIN usuarios AS US ON US.id = MS.usuario_id
  LEFT JOIN LATERAL (
    SELECT
      TC.valor
    FROM tipos_cambio AS TC
    WHERE TC.usuario_id = MS.usuario_id
      AND TC.moneda_origen = MS.moneda
      AND TC.moneda_destino = US.moneda_base
      AND TC.fecha <= MS.fecha
    ORDER BY TC.fecha DESC
    LIMIT 1
  ) AS TB ON TRUE
)
SELECT
  MT.id,
  MT.usuario_id,
  MT.cuenta_id,
  MT.categoria_id,
  MT.tipo,
  MT.estado,
  MT.fecha,
  MT.concepto,
  MT.importe,
  MT.moneda,
  MT.transferencia_tipo,
  MT.transferencia_id,
  MT.deleted_at,
  MT.tipo_cambio_guardado,
  MT.fecha_tipo_cambio,
  MT.moneda_base_tc,
  MT.tipo_cambio_origen,
  MT.moneda_base,
  MT.tc_aplicado,
  CASE
    WHEN MT.moneda = MT.moneda_base THEN 'no_requiere'
    WHEN MT.tc_aplicado IS NOT NULL THEN 'convertido'
    ELSE 'pendiente'
  END AS estado_conversion,
  CASE
    WHEN MT.tc_aplicado IS NOT NULL THEN ROUND(MT.importe * MT.tc_aplicado, 2)::NUMERIC(18,2)
    ELSE NULL
  END AS importe_base,
  MT.origen,
  MT.direccion,
  MT.motivo,
  MT.nota,
  MT.importe_firmado,
  CASE
    WHEN MT.tc_aplicado IS NOT NULL THEN ROUND(MT.importe_firmado * MT.tc_aplicado, 2)::NUMERIC(18,2)
    ELSE NULL
  END AS importe_firmado_base,
  MT.created_at,
  MT.updated_at
FROM movimientos_tc AS MT;

-- ---------------------------------------------------------------------------
-- 7. Permisos de runtime para los objetos nuevos
--    (los privilegios por defecto de 001 ya cubren tablas/vistas futuras;
--    se dejan explícitos para instalaciones con otro rol creador).
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ajustes_saldo TO cierremes_app;
GRANT SELECT ON vw_movimientos_saldo TO cierremes_app;
GRANT SELECT ON vw_movimientos_periodo TO cierremes_app;
GRANT SELECT ON vw_movimientos_consolidado TO cierremes_app;

COMMIT;
