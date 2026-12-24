-- ============================================================================
-- CierreMes / cierremes-app-back — FR-06 Ingresos y gastos recurrentes
-- PROPUESTA de DDL para revisión (NO aplicar a dev/stg/prod todavía).
-- Requisito: requisitos-finanzas.md, FR-06 (líneas 400-421) + AC-06.6 a 06.10.
-- Sobre 001, 004, 005, 006, 007, 008, 009 y 010. No toca 001..010.
--
-- Resumen del modelo:
--   1. recurrentes: plantilla (concepto, tipo, importe, categoría, cuenta,
--      frecuencia, día, vigencia, estado activo/pausado).
--   2. movimientos.recurrente_id + movimientos.recurrente_fecha:
--      origen de cada movimiento generado. La clave única
--      (recurrente_id, recurrente_fecha) impide duplicar una ocurrencia.
--   3. procesos_recurrentes: fila única con el último día calendario
--      procesado por la tarea diaria/endpoint manual (watermark global).
--   4. La generación concreta (PL/pgSQL) se implementa en la migración final;
--      acá queda el esquema que necesita. Los movimientos generados se crean
--      con estado = 0 (Pendiente) y fecha = recurrente_fecha.
--
-- Frecuencias:
--   'mensual': dia_ejecucion 1..31. Si el mes no tiene ese día, se usa el
--              último día del mes (31 -> 28/29 en febrero, 30 en abril, etc.).
--   'semanal': dia_ejecucion 1..7 con ISO: 1 = lunes ... 7 = domingo.
--   'anual':   mes y día salen de fecha_inicio. dia_ejecucion debe coincidir
--              con EXTRACT(DAY FROM fecha_inicio). Un 29/02 se corre al 28/02
--              en años no bisiestos por la regla general de día inexistente
--              (confirmar con producto si prefieren omitir ese año).
--
-- Fuera de esta migración (pertenecen a otras FR):
--   - FR-15 (tarjetas de crédito): imputación de suscripciones al resumen
--     según cierre/vencimiento, moneda USD/ARS, deuda y tipo de cambio.
--     Acá la plantilla solo apunta a una cuenta (que puede ser de tipo
--     'Tarjeta de crédito'); el importe se expresa en la moneda de la cuenta.
--   - FR-18 (planes): marca de cuenta en "solo lectura" y límites de plan.
--     Hoy cuentas solo tiene archivada_en/deleted_at; el generador filtra
--     archivadas/borradas y deberá sumar el chequeo de FR-18 cuando exista.
--   - FR-14 (recordatorios): solo consumirá estas plantillas y movimientos.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Plantillas de ingresos/gastos recurrentes
-- ---------------------------------------------------------------------------
CREATE TABLE recurrentes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id    uuid         NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  cuenta_id     uuid         NOT NULL,
  categoria_id  uuid         NOT NULL,
  tipo          varchar(10)  NOT NULL,
  concepto      text         NOT NULL,
  importe       numeric(18,2) NOT NULL,
  frecuencia    varchar(10)  NOT NULL,
  dia_ejecucion smallint     NOT NULL,
  fecha_inicio  date         NOT NULL,
  fecha_fin     date,
  estado        varchar(10)  NOT NULL DEFAULT 'activa',
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  deleted_at    timestamptz,

  CONSTRAINT ck_recurrentes_tipo
    CHECK (tipo IN ('Ingreso', 'Egreso')),
  CONSTRAINT ck_recurrentes_concepto
    CHECK (btrim(concepto) <> ''),
  CONSTRAINT ck_recurrentes_importe
    CHECK (importe > 0),
  CONSTRAINT ck_recurrentes_frecuencia
    CHECK (frecuencia IN ('mensual', 'semanal', 'anual')),
  CONSTRAINT ck_recurrentes_estado
    CHECK (estado IN ('activa', 'pausada')),
  CONSTRAINT ck_recurrentes_dia
    CHECK (
      (frecuencia = 'semanal' AND dia_ejecucion BETWEEN 1 AND 7)
      OR (frecuencia = 'mensual' AND dia_ejecucion BETWEEN 1 AND 31)
      OR (frecuencia = 'anual'
          AND dia_ejecucion BETWEEN 1 AND 31
          AND dia_ejecucion = EXTRACT(DAY FROM fecha_inicio)::smallint)
    ),
  CONSTRAINT ck_recurrentes_vigencia
    CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),

  -- Destinos de las FK compuestas de movimientos.recurrente_id.
  CONSTRAINT uq_recurrentes_id_usuario UNIQUE (id, usuario_id),

  -- Dueño y tipo: la cuenta y la categoría deben ser del usuario de la
  -- plantilla; la categoría además debe corresponder al tipo Ingreso/Egreso.
  CONSTRAINT fk_recurrentes_cuenta
    FOREIGN KEY (cuenta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_recurrentes_categoria
    FOREIGN KEY (categoria_id, tipo, usuario_id)
    REFERENCES categorias (id, tipo, usuario_id) ON DELETE RESTRICT
);

-- Listado del usuario y selección de plantillas activas para la tarea diaria.
CREATE INDEX ix_recurrentes_usuario
  ON recurrentes (usuario_id)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_recurrentes_activas
  ON recurrentes (estado, fecha_inicio, fecha_fin)
  WHERE deleted_at IS NULL;
-- Necesarios para las FK compuestas al borrar/actualizar cuentas o categorías.
CREATE INDEX ix_recurrentes_cuenta ON recurrentes (cuenta_id);
CREATE INDEX ix_recurrentes_categoria ON recurrentes (categoria_id);

-- ---------------------------------------------------------------------------
-- 2. Relación plantilla -> movimientos generados
--    recurrente_fecha = fecha de la ocurrencia programada (clave idempotente),
--    distinta de movimientos.fecha: si el usuario edita la fecha del movimiento
--    pendiente, la ocurrencia original sigue ocupando su lugar y no se vuelve
--    a generar.
-- ---------------------------------------------------------------------------
ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS recurrente_id uuid;
ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS recurrente_fecha date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE
      PC.conname = 'ck_mov_recurrente_coherente'
      AND PC.conrelid = 'movimientos'::REGCLASS
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_recurrente_coherente
      CHECK ((recurrente_id IS NULL) = (recurrente_fecha IS NULL));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE
      PC.conname = 'fk_mov_recurrente'
      AND PC.conrelid = 'movimientos'::REGCLASS
  ) THEN
    -- Integridad de tenant: el movimiento y la plantilla deben ser del mismo
    -- usuario. RESTRICT + soft delete de la plantilla conserva el historial.
    ALTER TABLE movimientos
      ADD CONSTRAINT fk_mov_recurrente
      FOREIGN KEY (recurrente_id, usuario_id)
      REFERENCES recurrentes (id, usuario_id) ON DELETE RESTRICT;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE
      PC.conname = 'uq_mov_recurrente_fecha'
      AND PC.conrelid = 'movimientos'::REGCLASS
  ) THEN
    -- Clave de idempotencia: una sola fila por plantilla y ocurrencia.
    -- Los movimientos comunes tienen ambos campos NULL y PostgreSQL permite
    -- múltiples NULL en un UNIQUE normal.
    ALTER TABLE movimientos
      ADD CONSTRAINT uq_mov_recurrente_fecha
      UNIQUE (recurrente_id, recurrente_fecha);
  END IF;
END $$;

-- Un movimiento generado nace Pendiente y con la fecha de su ocurrencia.
-- El origen (recurrente_id, recurrente_fecha) no se puede cambiar después;
-- el usuario sí puede editar el movimiento, confirmarlo como pagado o
-- borrarlo lógicamente como cualquier movimiento.
CREATE OR REPLACE FUNCTION trg_movimientos_recurrente_coherente()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.recurrente_id IS NOT NULL THEN
    IF NEW.estado <> 0 THEN
      RAISE EXCEPTION
        'Un movimiento generado por un recurrente debe quedar Pendiente'
        USING ERRCODE = 'CM015';
    END IF;
    IF NEW.fecha IS DISTINCT FROM NEW.recurrente_fecha THEN
      RAISE EXCEPTION
        'La fecha del movimiento debe coincidir con la ocurrencia del recurrente'
        USING ERRCODE = 'CM016';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE'
     AND (NEW.recurrente_id IS DISTINCT FROM OLD.recurrente_id
          OR NEW.recurrente_fecha IS DISTINCT FROM OLD.recurrente_fecha) THEN
    RAISE EXCEPTION
      'No se puede cambiar el recurrente ni la ocurrencia de un movimiento'
      USING ERRCODE = 'CM017';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_recurrente_coherente ON movimientos;
CREATE TRIGGER trg_movimientos_recurrente_coherente
BEFORE INSERT OR UPDATE OF recurrente_id, recurrente_fecha ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_recurrente_coherente();

-- ---------------------------------------------------------------------------
-- 3. Estado del proceso diario (singleton)
--    ultimo_proceso = último día calendario ya procesado (inclusive) en la
--    zona horaria de la app (America/Argentina/Cordoba). NULL = nunca corrió.
--    El generador hace SELECT ... FOR UPDATE de esta fila, procesa las
--    ocurrencias del rango (ultimo_proceso, hoy] y actualiza ultimo_proceso =
--    hoy en la misma transacción. Si el proceso falla, todo vuelve atrás y
--    la próxima ejecución reintenta. La clave única de movimientos es la
--    última barrera contra duplicados (doble click, endpoint manual + tarea).
-- ---------------------------------------------------------------------------
CREATE TABLE procesos_recurrentes (
  id               uuid         PRIMARY KEY,
  ultimo_proceso   date,
  actualizado_en   timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_procesos_recurrentes_singleton CHECK (id = '6f0c3a52-9d1e-4b7a-8c4d-2a5e1f7b9c01'::uuid)
);

INSERT INTO procesos_recurrentes (
  id
)
VALUES ('6f0c3a52-9d1e-4b7a-8c4d-2a5e1f7b9c01'::uuid)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Vista de plantillas vigentes: activas, no borradas, con cuenta y
--    categoría activas (ni borradas ni archivadas). El generador filtra esta
--    vista por rango de fechas y usuario.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_recurrentes_vigentes AS
SELECT
  RE.id,
  RE.usuario_id,
  RE.cuenta_id,
  RE.categoria_id,
  RE.tipo,
  RE.concepto,
  RE.importe,
  RE.frecuencia,
  RE.dia_ejecucion,
  RE.fecha_inicio,
  RE.fecha_fin
FROM recurrentes AS RE
INNER JOIN cuentas AS CU ON CU.id = RE.cuenta_id
INNER JOIN categorias AS CA ON CA.id = RE.categoria_id
WHERE
  RE.deleted_at IS NULL
  AND RE.estado = 'activa'
  AND CU.deleted_at IS NULL
  AND CU.archivada_en IS NULL
  AND CA.deleted_at IS NULL
  AND CA.archivada_en IS NULL;

COMMIT;
