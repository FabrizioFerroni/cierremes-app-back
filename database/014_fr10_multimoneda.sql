-- ============================================================================
-- CierreMes / cierremes-app-back — FR-10 Multimoneda
-- Migración prevista: 014 (siguiente a 013_fr07_presupuestos.sql).
-- Requisito: requisitos-finanzas.md, FR-10 (AC-10.1 a AC-10.7).
-- Aditiva e idempotente. Sobre 001..013; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   1. usuarios.moneda_base char(3) NOT NULL DEFAULT 'ARS':
--      moneda base elegida/confirmada por el usuario. Queda guardada para
--      FR-11 (perfil); acá no se crean endpoints ni lógica de perfil.
--      La detección por país/IP es solo sugerencia de la app: nunca cambia
--      este valor sin confirmación. Cambiarlo no toca los movimientos.
--   2. tipos_cambio: tabla diaria cargada por cada usuario (sin proveedor
--      externo). Un valor por usuario, par de monedas y fecha; la API hace
--      UPSERT/UPDATE si corrige el mismo día. Se guarda el par explícito
--      origen -> destino para que sobreviva a un cambio de moneda base.
--   3. movimientos.moneda: moneda original del movimiento. Se completa desde
--      cuentas.moneda y un trigger impide que difiera de la moneda de la
--      cuenta (CM020). Los movimientos existentes se backfillean.
--   4. movimientos.tipo_cambio, fecha_tipo_cambio, moneda_base_tc,
--      tipo_cambio_origen: TC congelado al registrar el movimiento, fecha
--      del TC, moneda base a la que se cotizó y origen ('manual' o 'tabla').
--      Se exige el bloque completo o todo NULL. Un movimiento sin TC cuya
--      moneda difiera de la base actual queda "pendiente de conversión".
--      El trigger CM021 valida que el TC sea positivo, entre monedas
--      distintas y cotizado contra la moneda base vigente al fijarlo.
--      Editar el TC de un movimiento solo afecta esa fila; no hay recálculo
--      de históricos.
--   5. Transferencias internas entre monedas distintas: el trigger diferido
--      de grupo ahora permite importes distintos cuando las monedas son
--      distintas. Si las monedas son iguales sigue exigiendo mismo importe.
--      Sigue exigiendo dos patas activas, una Egreso y una Ingreso, cuentas
--      distintas, mismo usuario, fecha y estado (CM010/CM011).
--   6. Vistas de consolidación (no guardan importe_base para no quedar
--      obsoletas al cambiar la moneda base, AC-10.7):
--        - vw_movimientos_consolidado: moneda base actual, TC aplicado,
--          estado de conversión ('no_requiere' | 'convertido' | 'pendiente')
--          e importe_base. Usa el TC guardado si fue cotizado contra la
--          moneda base actual; si no, busca en tipos_cambio el último valor
--          del par moneda del movimiento -> moneda base actual con
--          fecha <= fecha del movimiento. Si no hay TC, importe_base es NULL
--          y el movimiento queda pendiente (se excluye del consolidado).
--        - vw_transferencias_cambio: por transferencia interna entre
--          monedas distintas expone la "diferencia de cambio" en moneda base
--          (valor base de la pata Egreso - valor base de la pata Ingreso),
--          separada de ingresos/egresos operativos. NULL/pendiente si falta
--          algún TC.
--
-- Errores:
--   23514 por CHECK (moneda, TC, moneda_base_tc, origen, valor del TC).
--   23505 por TC duplicado del mismo usuario, par y fecha.
--   23503 por FK (usuario/cuenta/categoría inexistente o de otro tenant).
--   CM010 -> una transferencia interna no tiene exactamente dos patas activas.
--   CM011 -> las dos patas no son coherentes (misma cuenta, distinto usuario,
--            fecha o estado, tipos no opuestos, o distinto importe entre
--            cuentas de la misma moneda).
--   CM020 -> la moneda del movimiento no coincide con la moneda de la cuenta.
--   CM021 -> TC inválido: monedas iguales o moneda_base_tc distinta de la
--            moneda base vigente del usuario al fijar/editar el TC.
--
-- Fuera de esta migración:
--   - Endpoints y pantalla de perfil (FR-11).
--   - UI/servicios de carga de la tabla diaria y de consolidación (FR-10
--     backend/frontend), y adaptación del servicio de transferencias para
--     aceptar monedas distintas.
--   - Impuestos, redondeos por moneda o cotizaciones provistas por terceros.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Moneda base del usuario
-- ---------------------------------------------------------------------------
ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS moneda_base char(3) NOT NULL DEFAULT 'ARS';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_usuarios_moneda_base'
      AND conrelid = 'usuarios'::regclass
  ) THEN
    ALTER TABLE usuarios
      ADD CONSTRAINT ck_usuarios_moneda_base
      CHECK (moneda_base ~ '^[A-Z]{3}$');
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Tabla diaria de tipos de cambio cargada por el usuario
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tipos_cambio (
  id             uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid           NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  moneda_origen  char(3)        NOT NULL,
  moneda_destino char(3)        NOT NULL,
  fecha          date           NOT NULL,
  valor          numeric(18,8)  NOT NULL,
  created_at     timestamptz    NOT NULL DEFAULT now(),
  updated_at     timestamptz    NOT NULL DEFAULT now(),

  CONSTRAINT ck_tipos_cambio_moneda_origen
    CHECK (moneda_origen ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_tipos_cambio_moneda_destino
    CHECK (moneda_destino ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_tipos_cambio_distintas
    CHECK (moneda_origen <> moneda_destino),
  CONSTRAINT ck_tipos_cambio_valor
    CHECK (valor > 0),
  CONSTRAINT uq_tipos_cambio_usuario_par_fecha
    UNIQUE (usuario_id, moneda_origen, moneda_destino, fecha)
);

-- Búsqueda del último TC del par hasta una fecha (consolidación).
CREATE INDEX IF NOT EXISTS ix_tipos_cambio_usuario_par_fecha
  ON tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha DESC);

-- ---------------------------------------------------------------------------
-- 3-4. Moneda original y tipo de cambio congelado en cada movimiento
-- ---------------------------------------------------------------------------
ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS moneda char(3);

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS tipo_cambio numeric(18,8);

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS fecha_tipo_cambio date;

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS moneda_base_tc char(3);

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS tipo_cambio_origen varchar(8);

-- Backfill de movimientos existentes: la moneda original es la de su cuenta.
-- Se quita antes el trigger diferido de grupo (010) para que este UPDATE no
-- deje eventos de trigger pendientes que impidan los ALTER TABLE posteriores
-- de esta misma transacción; se vuelve a crear en la sección 5.
DROP TRIGGER IF EXISTS trg_movimientos_transferencia_grupo ON movimientos;

UPDATE movimientos AS MO
SET moneda = CU.moneda
FROM cuentas AS CU
WHERE CU.id = MO.cuenta_id
  AND MO.moneda IS NULL;

ALTER TABLE movimientos
  ALTER COLUMN moneda SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_moneda'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_moneda
      CHECK (moneda ~ '^[A-Z]{3}$');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_tc_positivo'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_tc_positivo
      CHECK (tipo_cambio IS NULL OR tipo_cambio > 0);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_tc_coherente'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_tc_coherente
      CHECK (
        (
          tipo_cambio IS NULL
          AND fecha_tipo_cambio IS NULL
          AND moneda_base_tc IS NULL
          AND tipo_cambio_origen IS NULL
        )
        OR (
          tipo_cambio IS NOT NULL
          AND fecha_tipo_cambio IS NOT NULL
          AND moneda_base_tc IS NOT NULL
          AND tipo_cambio_origen IS NOT NULL
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_moneda_base_tc'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_moneda_base_tc
      CHECK (moneda_base_tc IS NULL OR moneda_base_tc ~ '^[A-Z]{3}$');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_tipo_cambio_origen'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_tipo_cambio_origen
      CHECK (tipo_cambio_origen IS NULL
             OR tipo_cambio_origen IN ('manual', 'tabla'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_mov_tc_monedas_distintas'
      AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_tc_monedas_distintas
      CHECK (tipo_cambio IS NULL OR moneda <> moneda_base_tc);
  END IF;
END $$;

-- Índice para consolidar por usuario y fecha (dashboard/reportes).
CREATE INDEX IF NOT EXISTS ix_movimientos_usuario_moneda_fecha
  ON movimientos (usuario_id, moneda, fecha DESC)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 3a. CM020: la moneda del movimiento es siempre la de su cuenta.
--     En INSERT sin moneda (clientes viejos) se completa desde la cuenta.
--     Si viene distinta, o si en UPDATE no coincide con la cuenta nueva,
--     falla: cambiar de cuenta a otra moneda exige actualizar moneda y TC.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_moneda_cuenta()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_moneda char(3);
BEGIN
  SELECT
    CU.moneda
  INTO
    v_moneda
  FROM cuentas AS CU
  WHERE CU.id = NEW.cuenta_id;

  -- Si la cuenta no existe, la FK fk_mov_cuenta lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.moneda IS NULL THEN
    NEW.moneda := v_moneda;
    RETURN NEW;
  END IF;

  IF NEW.moneda IS DISTINCT FROM v_moneda THEN
    RAISE EXCEPTION
      'La moneda del movimiento debe coincidir con la moneda de la cuenta'
      USING ERRCODE = 'CM020';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_moneda_cuenta ON movimientos;
CREATE TRIGGER trg_movimientos_moneda_cuenta
BEFORE INSERT OR UPDATE OF cuenta_id, moneda ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_moneda_cuenta();

-- ---------------------------------------------------------------------------
-- 4a. CM021: coherencia del TC con la moneda del movimiento y la base actual.
--     Se valida al insertar y cuando cambian moneda/usuario o cualquier campo
--     del TC. Editar otros campos de un movimiento viejo no revalida su TC:
--     si el usuario cambió la moneda base después, el TC histórico se conserva.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_tc_valido()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_moneda_base char(3);
BEGIN
  IF NEW.tipo_cambio IS NULL THEN
    RETURN NEW;
  END IF;

  -- Si falta alguna parte del bloque de TC, deja pasar para que el CHECK
  -- ck_mov_tc_coherente lance 23514 con el error de coherencia.
  IF NEW.fecha_tipo_cambio IS NULL
     OR NEW.moneda_base_tc IS NULL
     OR NEW.tipo_cambio_origen IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.usuario_id IS NOT DISTINCT FROM OLD.usuario_id
     AND NEW.moneda IS NOT DISTINCT FROM OLD.moneda
     AND NEW.tipo_cambio IS NOT DISTINCT FROM OLD.tipo_cambio
     AND NEW.fecha_tipo_cambio IS NOT DISTINCT FROM OLD.fecha_tipo_cambio
     AND NEW.moneda_base_tc IS NOT DISTINCT FROM OLD.moneda_base_tc
     AND NEW.tipo_cambio_origen IS NOT DISTINCT FROM OLD.tipo_cambio_origen THEN
    RETURN NEW;
  END IF;

  SELECT
    US.moneda_base
  INTO
    v_moneda_base
  FROM usuarios AS US
  WHERE US.id = NEW.usuario_id;

  -- Si el usuario no existe, la FK lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.moneda = NEW.moneda_base_tc THEN
    RAISE EXCEPTION
      'El tipo de cambio solo corresponde entre monedas distintas'
      USING ERRCODE = 'CM021';
  END IF;

  IF NEW.moneda_base_tc IS DISTINCT FROM v_moneda_base THEN
    RAISE EXCEPTION
      'La moneda base del tipo de cambio debe ser la moneda base actual del usuario'
      USING ERRCODE = 'CM021';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_tc_valido ON movimientos;
CREATE TRIGGER trg_movimientos_tc_valido
BEFORE INSERT OR UPDATE OF usuario_id, moneda, tipo_cambio, fecha_tipo_cambio, moneda_base_tc, tipo_cambio_origen ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_tc_valido();

-- ---------------------------------------------------------------------------
-- 5. Integridad del grupo de transferencia interna con monedas distintas.
--    Mismo trigger diferido de 010, reemplazado para FR-10:
--      - monedas iguales: mismo importe (regla de FR-05 intacta).
--      - monedas distintas: se permiten importes distintos en origen/destino.
--        Cada pata conserva su moneda de cuenta y su TC a la base; la
--        diferencia de cambio se expone en vw_transferencias_cambio.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_transferencia_grupo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_ids          uuid[] := ARRAY[]::uuid[];
  v_id           uuid;
  v_activas      integer;
  v_usuarios     integer;
  v_cuentas      integer;
  v_tipos        integer;
  v_importes     integer;
  v_monedas      integer;
  v_fechas       integer;
  v_estados      integer;
  v_no_internas  integer;
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.transferencia_id IS NOT NULL THEN
    v_ids := array_append(v_ids, NEW.transferencia_id);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.transferencia_id IS NOT NULL THEN
      v_ids := array_append(v_ids, OLD.transferencia_id);
    END IF;
  ELSIF TG_OP = 'UPDATE'
        AND OLD.transferencia_id IS NOT NULL
        AND OLD.transferencia_id IS DISTINCT FROM NEW.transferencia_id THEN
    v_ids := array_append(v_ids, OLD.transferencia_id);
  END IF;

  FOR v_id IN
    SELECT DISTINCT XX
    FROM unnest(v_ids) AS XX
    ORDER BY XX
  LOOP
    SELECT
      COUNT(*) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.usuario_id) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.cuenta_id) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.tipo) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.importe) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.moneda) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.fecha) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(DISTINCT MO.estado) FILTER (WHERE MO.deleted_at IS NULL),
      COUNT(*) FILTER (WHERE MO.deleted_at IS NULL AND MO.transferencia_tipo IS DISTINCT FROM 'interna')
    INTO
      v_activas,
      v_usuarios,
      v_cuentas,
      v_tipos,
      v_importes,
      v_monedas,
      v_fechas,
      v_estados,
      v_no_internas
    FROM movimientos AS MO
    WHERE MO.transferencia_id = v_id;

    -- Grupo borrado por completo (lógico o físico): no hay nada que validar.
    IF v_activas = 0 THEN
      CONTINUE;
    END IF;

    IF v_activas <> 2 THEN
      RAISE EXCEPTION
        'Una transferencia interna debe tener exactamente dos patas activas (tiene %)', v_activas
        USING ERRCODE = 'CM010';
    END IF;

    IF v_no_internas > 0 THEN
      RAISE EXCEPTION
        'El grupo de transferencia interna contiene patas que no son internas'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_usuarios <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna deben ser del mismo usuario'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_cuentas <> 2 THEN
      RAISE EXCEPTION
        'Las cuentas de origen y destino de una transferencia interna deben ser distintas'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_tipos <> 2 THEN
      RAISE EXCEPTION
        'Una transferencia interna necesita una pata de Egreso y otra de Ingreso'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_fechas <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna deben tener la misma fecha'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_estados <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna deben tener el mismo estado'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_monedas NOT IN (1, 2) THEN
      RAISE EXCEPTION
        'Las patas de una transferencia interna no tienen monedas coherentes'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_monedas = 1 AND v_importes <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna de la misma moneda deben tener el mismo importe'
        USING ERRCODE = 'CM011';
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_transferencia_grupo ON movimientos;
CREATE CONSTRAINT TRIGGER trg_movimientos_transferencia_grupo
AFTER INSERT OR UPDATE OR DELETE ON movimientos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_transferencia_grupo();

-- ---------------------------------------------------------------------------
-- 6. Consolidación en moneda base actual
--    - No se guarda importe_base en tablas: se calcula con la moneda base
--      vigente para que un cambio de base no reescriba históricos.
--    - TC guardado en el movimiento solo se aplica si su moneda_base_tc es
--      la base actual; si no, se busca el último TC diario del par directo
--      hacia la base actual con fecha <= fecha del movimiento.
--    - Sin TC aplicable y con moneda distinta de la base: pendiente y
--      importe_base NULL, para excluirlo del consolidado (AC-10.6).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_movimientos_consolidado AS
WITH movimientos_tc AS (
  SELECT
    MO.id,
    MO.usuario_id,
    MO.cuenta_id,
    MO.categoria_id,
    MO.tipo,
    MO.estado,
    MO.fecha,
    MO.concepto,
    MO.importe,
    MO.moneda,
    MO.transferencia_tipo,
    MO.transferencia_id,
    MO.deleted_at,
    MO.tipo_cambio AS tipo_cambio_guardado,
    MO.fecha_tipo_cambio,
    MO.moneda_base_tc,
    MO.tipo_cambio_origen,
    US.moneda_base,
    CASE
      WHEN MO.moneda = US.moneda_base THEN 1::NUMERIC(18,8)
      WHEN MO.tipo_cambio IS NOT NULL AND MO.moneda_base_tc = US.moneda_base THEN MO.tipo_cambio
      ELSE TB.valor
    END AS tc_aplicado
  FROM movimientos AS MO
  INNER JOIN usuarios AS US ON US.id = MO.usuario_id
  LEFT JOIN LATERAL (
    SELECT
      TC.valor
    FROM tipos_cambio AS TC
    WHERE TC.usuario_id = MO.usuario_id
      AND TC.moneda_origen = MO.moneda
      AND TC.moneda_destino = US.moneda_base
      AND TC.fecha <= MO.fecha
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
  END AS importe_base
FROM movimientos_tc AS MT;

-- ---------------------------------------------------------------------------
-- 6a. Diferencia de cambio en transferencias internas entre monedas distintas
--     Diferencia = valor en moneda base de la pata Egreso - valor en moneda
--     base de la pata Ingreso. Positiva = pérdida por conversión; negativa =
--     ganancia. Se reporta aparte; no es ingreso/gasto operativo.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_transferencias_cambio AS
WITH transferencias AS (
  SELECT
    MC.usuario_id,
    MC.transferencia_id,
    MAX(MC.moneda_base) AS moneda_base,
    MAX(MC.fecha) AS fecha,
    MAX(MC.estado) AS estado,
    MAX(MC.importe) FILTER (WHERE MC.tipo = 'Egreso') AS importe_origen,
    MAX(MC.moneda) FILTER (WHERE MC.tipo = 'Egreso') AS moneda_origen,
    MAX(MC.tc_aplicado) FILTER (WHERE MC.tipo = 'Egreso') AS tc_origen,
    MAX(MC.importe_base) FILTER (WHERE MC.tipo = 'Egreso') AS valor_base_origen,
    MAX(MC.importe) FILTER (WHERE MC.tipo = 'Ingreso') AS importe_destino,
    MAX(MC.moneda) FILTER (WHERE MC.tipo = 'Ingreso') AS moneda_destino,
    MAX(MC.tc_aplicado) FILTER (WHERE MC.tipo = 'Ingreso') AS tc_destino,
    MAX(MC.importe_base) FILTER (WHERE MC.tipo = 'Ingreso') AS valor_base_destino
  FROM vw_movimientos_consolidado AS MC
  WHERE MC.transferencia_id IS NOT NULL
    AND MC.transferencia_tipo = 'interna'
    AND MC.deleted_at IS NULL
  GROUP BY MC.usuario_id, MC.transferencia_id
)
SELECT
  TR.usuario_id,
  TR.transferencia_id,
  TR.fecha,
  TR.estado,
  TR.moneda_base,
  TR.importe_origen,
  TR.moneda_origen,
  TR.tc_origen,
  TR.valor_base_origen,
  TR.importe_destino,
  TR.moneda_destino,
  TR.tc_destino,
  TR.valor_base_destino,
  CASE
    WHEN TR.moneda_origen <> TR.moneda_destino THEN 'diferencia_cambio'
    ELSE NULL
  END AS marca,
  CASE
    WHEN TR.moneda_origen <> TR.moneda_destino
      AND TR.valor_base_origen IS NOT NULL
      AND TR.valor_base_destino IS NOT NULL
    THEN ROUND(TR.valor_base_origen - TR.valor_base_destino, 2)::NUMERIC(18,2)
    ELSE NULL
  END AS diferencia_cambio,
  CASE
    WHEN TR.moneda_origen = TR.moneda_destino THEN 'no_requiere'
    WHEN TR.valor_base_origen IS NOT NULL AND TR.valor_base_destino IS NOT NULL THEN 'convertido'
    ELSE 'pendiente'
  END AS estado_conversion
FROM transferencias AS TR;

-- ---------------------------------------------------------------------------
-- 7. Permisos de runtime para los objetos nuevos
--    (los privilegios por defecto de 001 ya cubren tablas/vistas futuras;
--    se dejan explícitos para instalaciones con otro rol creador)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON tipos_cambio TO cierremes_app;
GRANT SELECT ON vw_movimientos_consolidado TO cierremes_app;
GRANT SELECT ON vw_transferencias_cambio TO cierremes_app;

COMMIT;
