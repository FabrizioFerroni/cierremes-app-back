-- ============================================================================
-- CierreMes / cierremes-app-back — FR-15 Tarjetas de crédito y compras en cuotas
-- Migración prevista: 021 (siguiente a 020_fr16_triggers_por_sentencia.sql).
-- Issue #41. Requisito: requisitos-finanzas.md, FR-15 (AC-15.1 a AC-15.17).
-- Aditiva e idempotente. Sobre 001..020; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   La tarjeta sigue siendo una cuenta de tipo 'Tarjeta de crédito' (FR-01).
--   Se agregan a cuentas el emisor y la cuenta de pago habitual. El estado
--   activa/archivada sigue siendo cuentas.archivada_en.
--   1. tarjetas_calendario: una fila por tarjeta y mes calendario (periodo =
--      día 1) con fecha_cierre y fecha_vencimiento. Configurar un mes no
--      modifica los demás (AC-15.12). Las fechas del resumen quedan
--      congeladas en resumenes_tarjeta.
--   2. compras_tarjeta: compra con tarjeta (comercio, fecha, categoría,
--      moneda ARS/USD, total, cantidad de cuotas, primer período y estado
--      activa/anulada). En ARS admite 1..60 cuotas; en USD solo 1 cuota
--      (AC-15.11). La moneda debe ser la de la tarjeta o USD/ARS según
--      corresponda al movimiento de la cuota.
--   3. cuotas_tarjeta: una fila por cuota, con movimiento_id obligatorio.
--      Cada cuota es un movimiento de egreso de la tarjeta (misma cuenta,
--      usuario, categoría, moneda e importe). El período avanza mes a mes
--      desde primer_periodo y fecha_vencimiento sale del calendario. El
--      importe de cada cuota se valida con fn_importe_cuota_tarjeta(): la
--      última absorbe la diferencia de centavos (AC-15.1, AC-15.2).
--      Un trigger diferido sobre compras_tarjeta exige que al confirmar la
--      transacción existan exactamente cantidad_cuotas cuotas y que su suma
--      sea igual a importe_total.
--   4. suscripciones_tarjeta: gasto recurrente mensual (ARS/USD) sin número
--      de cuotas, con tarjeta de crédito. Puede vincularse a un recurrente
--      mensual de FR-06. cargos_suscripcion_tarjeta guarda cada cargo
--      mensual con su período y vencimiento y su movimiento de egreso.
--      El período se calcula con la fecha de cierre del mes: un cargo
--      posterior al cierre cae en el resumen siguiente (AC-15.16, AC-15.17).
--   5. resumenes_tarjeta: un resumen por tarjeta y período con saldo
--      anterior, consumos, suscripciones, cuotas (ARS/USD), pagos,
--      intereses/comisiones, saldo de cierre, pago mínimo, fechas de cierre
--      y vencimiento, estado, marca de listo para conciliar y archivo.
--      Los importes ARS/USD se guardan por separado para soportar tarjetas
--      con consumos en ambas monedas.
--   6. pagos_tarjeta: pago total o parcial, incluso anticipado, desde una
--      cuenta de origen a la tarjeta. Tipo de cambio registrado al pagar
--      (AC-15.14). Se vincula a una transferencia interna existente por
--      transferencia_id; un trigger diferido exige las dos patas activas:
--      egreso en la cuenta origen e ingreso en la tarjeta.
--   7. conciliaciones_tarjeta y diferencias_conciliacion_tarjeta: archivo
--      PDF/CSV/XLSX subido por el usuario y diferencias marcadas por tipo
--      (importe distinto, consumo no registrado, cuota/suscripción faltante,
--      etc.) para revisión (AC-15.13).
--
-- Restricciones de base y códigos:
--   23514 por CHECK (fechas, monedas, importes, estados, cuotas 1..60).
--   23505 por unicidad (calendario por tarjeta/mes, cuota por compra/número,
--          resumen por tarjeta/mes, cargo por suscripción/mes, movimiento
--          único por cuota/cargo, pago único por transferencia).
--   23503 por FK (tarjeta/categoría/cuenta/movimiento inexistente o de otro
--          usuario).
--   CM001 -> operación sobre una cuenta eliminada.
--   CM007 -> operación nueva sobre una cuenta archivada.
--   CM023 -> la cuenta indicada no es una tarjeta de crédito.
--   CM024 -> compra en USD con más de una cuota (AC-15.11, mensaje claro).
--   CM025 -> importe de cuota no coincide con total/cantidad; la última
--            absorbe centavos (AC-15.2).
--   CM026 -> compra sin todas sus cuotas o suma de cuotas distinta al total
--            (AC-15.1, AC-15.2, trigger diferido).
--   CM027 -> no se puede editar una compra con cuotas pagadas.
--   CM028 -> no se puede borrar/anular una cuota pagada; se revierte con
--            nota de crédito (AC-15.8).
--   CM029 -> movimiento de cuota/cargo incompatible (tipo, cuenta, usuario,
--            importe, moneda, categoría o fecha fuera del mes de vencimiento).
--   CM030 -> moneda del pago o de la cuenta origen incompatible.
--   CM031 -> el pago no corresponde a una transferencia interna completa.
--   CM032 -> fechas del resumen/calendario incoherentes o calendario de un
--            período con resumen cerrado.
--   CM033 -> número/período de cuota fuera de la secuencia de la compra.
--   CM034 -> suscripción vinculada inválida (no mensual, no egreso o de
--            otra tarjeta).
--
-- Vistas/funciones de apoyo:
--   fn_importe_cuota_tarjeta(total, cantidad, numero): reparte centavos.
--   fn_periodo_resumen_tarjeta(tarjeta, fecha): mes de resumen según cierre.
--   fn_vencimiento_tarjeta(tarjeta, periodo): vencimiento configurado.
--   vw_cuotas_por_terminar: compras activas con cuotas pendientes, cuántas
--   restan y fecha de la última cuota (AC-15.15).
--   vw_cargos_tarjeta: cuotas y cargos de suscripción en una sola lista.
--   vw_deuda_tarjeta: deuda y disponible por tarjeta y moneda (AC-15.7).
--
-- Cambios sobre objetos previos:
--   - CM020: una tarjeta admite movimientos en ARS y USD.
--   - cuentas.saldo suma solo la moneda de la cuenta; la deuda en la otra
--     moneda se lee en vw_deuda_tarjeta.
--   - vw_presupuestos_progreso cuenta como gastadas las cuotas y cargos del
--     período aunque sigan Pendientes (AC-15.3).
--   - Un movimiento generado por una cuota o cargo no se edita ni se borra
--     por fuera de ellos (CM029).
--   - Cambiar el calendario mueve el vencimiento de lo pendiente del mes.
--
-- Pago anticipado: la cuota pasa a 'pagada' pero su movimiento sigue
-- Pendiente hasta su fecha (CM008 no admite pagados futuros); la deuda ya
-- queda bien porque vw_deuda_tarjeta resta el pago y suma lo Pendiente.
--
-- Borrado definitivo de usuario (PerfilRepository), orden obligatorio y antes
-- de movimientos: diferencias_conciliacion_tarjeta, conciliaciones_tarjeta,
-- pagos_tarjeta, cuotas_tarjeta, cargos_suscripcion_tarjeta, compras_tarjeta,
-- suscripciones_tarjeta, resumenes_tarjeta, tarjetas_calendario.
--
-- Fuera de esta migración (API/servicios FR-15):
--   - CRUD de tarjetas, calendario, compras, suscripciones y resúmenes.
--   - Generación automática de movimientos y notas de crédito al anular.
--   - Conciliación de archivos y cálculos de intereses/comisiones.
--   - Ajuste de reportes/tablero para imputar egresos por vencimiento de
--     cuota y excluir pagos de tarjeta de los egresos operativos.
--   - Endpoints y contratos Angular.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Configuración de la tarjeta sobre cuentas (FR-01)
-- ---------------------------------------------------------------------------
ALTER TABLE cuentas
  ADD COLUMN IF NOT EXISTS emisor text;

ALTER TABLE cuentas
  ADD COLUMN IF NOT EXISTS cuenta_pago_habitual_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE PC.conname = 'ck_cuentas_emisor'
      AND PC.conrelid = 'cuentas'::REGCLASS
  ) THEN
    ALTER TABLE cuentas
      ADD CONSTRAINT ck_cuentas_emisor
      CHECK (emisor IS NULL OR BTRIM(emisor) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE PC.conname = 'ck_cuentas_pago_no_self'
      AND PC.conrelid = 'cuentas'::REGCLASS
  ) THEN
    ALTER TABLE cuentas
      ADD CONSTRAINT ck_cuentas_pago_no_self
      CHECK (cuenta_pago_habitual_id IS NULL OR cuenta_pago_habitual_id <> id);
  END IF;

  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE PC.conname = 'ck_cuentas_config_solo_credito'
      AND PC.conrelid = 'cuentas'::REGCLASS
  ) THEN
    ALTER TABLE cuentas
      ADD CONSTRAINT ck_cuentas_config_solo_credito
      CHECK (
        tipo = 'Tarjeta de crédito'
        OR (emisor IS NULL AND cuenta_pago_habitual_id IS NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT
      1
    FROM pg_constraint AS PC
    WHERE PC.conname = 'fk_cuentas_pago_habitual'
      AND PC.conrelid = 'cuentas'::REGCLASS
  ) THEN
    ALTER TABLE cuentas
      ADD CONSTRAINT fk_cuentas_pago_habitual
      FOREIGN KEY (cuenta_pago_habitual_id, usuario_id)
      REFERENCES cuentas (id, usuario_id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_cuentas_pago_habitual
  ON cuentas (cuenta_pago_habitual_id)
  WHERE cuenta_pago_habitual_id IS NOT NULL;

COMMENT ON COLUMN cuentas.emisor IS
  'Emisor de la tarjeta de crédito (FR-15); solo aplica a cuentas de tipo Tarjeta de crédito.';
COMMENT ON COLUMN cuentas.cuenta_pago_habitual_id IS
  'Cuenta bancaria sugerida para pagar el resumen de la tarjeta (FR-15).';

-- ---------------------------------------------------------------------------
-- 2. Tablas FR-15
-- ---------------------------------------------------------------------------

-- 2.1 Calendario de cierre y vencimiento por tarjeta y mes.
--     periodo = primer día del mes al que pertenece el resumen.
CREATE TABLE IF NOT EXISTS tarjetas_calendario (
  id                uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id        uuid        NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id        uuid        NOT NULL,
  periodo           date        NOT NULL,
  fecha_cierre      date        NOT NULL,
  fecha_vencimiento date        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT NOW(),
  updated_at        timestamptz NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_tarjetas_calendario_periodo
    CHECK (EXTRACT(DAY FROM periodo) = 1),
  CONSTRAINT ck_tarjetas_calendario_cierre_mes
    CHECK (
      EXTRACT(YEAR FROM fecha_cierre) = EXTRACT(YEAR FROM periodo)
      AND EXTRACT(MONTH FROM fecha_cierre) = EXTRACT(MONTH FROM periodo)
    ),
  CONSTRAINT ck_tarjetas_calendario_vencimiento
    CHECK (fecha_vencimiento > fecha_cierre),
  CONSTRAINT uq_tarjetas_calendario_tarjeta_periodo
    UNIQUE (tarjeta_id, periodo),
  CONSTRAINT uq_tarjetas_calendario_id_usuario
    UNIQUE (id, usuario_id),
  CONSTRAINT fk_tarjetas_calendario_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_tarjetas_calendario_usuario_periodo
  ON tarjetas_calendario (usuario_id, tarjeta_id, periodo);

-- 2.2 Compras con tarjeta (planes de cuotas o pago único USD).
CREATE TABLE IF NOT EXISTS compras_tarjeta (
  id                         uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id                 uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id                 uuid          NOT NULL,
  categoria_id               uuid          NOT NULL,
  tipo                       varchar(10)   NOT NULL DEFAULT 'Egreso',
  comercio                   text          NOT NULL,
  fecha                      date          NOT NULL,
  moneda                     char(3)       NOT NULL,
  importe_total              numeric(18,2) NOT NULL,
  cantidad_cuotas            smallint      NOT NULL,
  primer_periodo             date          NOT NULL,
  estado                     varchar(10)   NOT NULL DEFAULT 'activa',
  anulada_en                 timestamptz,
  nota_credito_movimiento_id uuid,
  created_at                 timestamptz   NOT NULL DEFAULT NOW(),
  updated_at                 timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_compras_tarjeta_tipo
    CHECK (tipo = 'Egreso'),
  CONSTRAINT ck_compras_tarjeta_comercio
    CHECK (BTRIM(comercio) <> ''),
  CONSTRAINT ck_compras_tarjeta_moneda
    CHECK (moneda IN ('ARS', 'USD')),
  CONSTRAINT ck_compras_tarjeta_importe
    CHECK (importe_total > 0),
  CONSTRAINT ck_compras_tarjeta_cuotas
    CHECK (cantidad_cuotas BETWEEN 1 AND 60),
  CONSTRAINT ck_compras_tarjeta_primer_periodo
    CHECK (EXTRACT(DAY FROM primer_periodo) = 1),
  CONSTRAINT ck_compras_tarjeta_primer_periodo_fecha
    CHECK (primer_periodo >= fecha - (EXTRACT(DAY FROM fecha)::INT - 1)),
  CONSTRAINT ck_compras_usd_pago_unico
    CHECK (moneda <> 'USD' OR cantidad_cuotas = 1),
  CONSTRAINT ck_compras_tarjeta_estado
    CHECK (estado IN ('activa', 'anulada')),
  CONSTRAINT ck_compras_tarjeta_anulada
    CHECK ((estado = 'anulada') = (anulada_en IS NOT NULL)),
  CONSTRAINT uq_compras_tarjeta_id_usuario_tarjeta
    UNIQUE (id, usuario_id, tarjeta_id),
  CONSTRAINT fk_compras_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_compras_tarjeta_categoria
    FOREIGN KEY (categoria_id, tipo, usuario_id)
    REFERENCES categorias (id, tipo, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_compras_tarjeta_nota_credito
    FOREIGN KEY (nota_credito_movimiento_id)
    REFERENCES movimientos (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_compras_tarjeta_tarjeta_fecha
  ON compras_tarjeta (tarjeta_id, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_compras_tarjeta_usuario_estado
  ON compras_tarjeta (usuario_id, estado, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_compras_tarjeta_categoria
  ON compras_tarjeta (categoria_id);

-- 2.3 Cuotas generadas por compras con tarjeta. Cada cuota referencia su
--     movimiento de egreso en la tarjeta.
CREATE TABLE IF NOT EXISTS cuotas_tarjeta (
  id                uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id        uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id        uuid          NOT NULL,
  compra_id         uuid          NOT NULL,
  movimiento_id     uuid          NOT NULL,
  numero            smallint      NOT NULL,
  importe           numeric(18,2) NOT NULL,
  periodo           date          NOT NULL,
  fecha_vencimiento date          NOT NULL,
  estado            varchar(10)   NOT NULL DEFAULT 'pendiente',
  pagada_en         timestamptz,
  anulada_en        timestamptz,
  created_at        timestamptz   NOT NULL DEFAULT NOW(),
  updated_at        timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_cuotas_tarjeta_numero
    CHECK (numero BETWEEN 1 AND 60),
  CONSTRAINT ck_cuotas_tarjeta_importe
    CHECK (importe > 0),
  CONSTRAINT ck_cuotas_tarjeta_periodo
    CHECK (EXTRACT(DAY FROM periodo) = 1),
  CONSTRAINT ck_cuotas_tarjeta_vencimiento
    CHECK (fecha_vencimiento > periodo),
  CONSTRAINT ck_cuotas_tarjeta_estado
    CHECK (estado IN ('pendiente', 'pagada', 'anulada')),
  CONSTRAINT ck_cuotas_tarjeta_pagada_en
    CHECK (estado <> 'pagada' OR pagada_en IS NOT NULL),
  CONSTRAINT ck_cuotas_tarjeta_anulada_en
    CHECK (estado <> 'anulada' OR anulada_en IS NOT NULL),
  CONSTRAINT uq_cuotas_tarjeta_compra_numero
    UNIQUE (compra_id, numero),
  CONSTRAINT uq_cuotas_tarjeta_compra_periodo
    UNIQUE (compra_id, periodo),
  CONSTRAINT uq_cuotas_tarjeta_movimiento
    UNIQUE (movimiento_id),
  CONSTRAINT fk_cuotas_tarjeta_compra
    FOREIGN KEY (compra_id, usuario_id, tarjeta_id)
    REFERENCES compras_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cuotas_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cuotas_tarjeta_movimiento
    FOREIGN KEY (movimiento_id)
    REFERENCES movimientos (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_cuotas_tarjeta_tarjeta_periodo
  ON cuotas_tarjeta (tarjeta_id, periodo, estado);
CREATE INDEX IF NOT EXISTS ix_cuotas_tarjeta_compra_estado
  ON cuotas_tarjeta (compra_id, estado);
CREATE INDEX IF NOT EXISTS ix_cuotas_tarjeta_vencimiento
  ON cuotas_tarjeta (fecha_vencimiento)
  WHERE estado = 'pendiente';

-- 2.4 Suscripciones mensuales con tarjeta (sin número fijo de cuotas).
CREATE TABLE IF NOT EXISTS suscripciones_tarjeta (
  id            uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id    uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id    uuid          NOT NULL,
  categoria_id  uuid          NOT NULL,
  tipo          varchar(10)   NOT NULL DEFAULT 'Egreso',
  recurrente_id uuid,
  concepto      text          NOT NULL,
  moneda        char(3)       NOT NULL,
  importe       numeric(18,2) NOT NULL,
  frecuencia    varchar(10)   NOT NULL DEFAULT 'mensual',
  fecha_inicio  date          NOT NULL,
  fecha_fin     date,
  estado        varchar(10)   NOT NULL DEFAULT 'activa',
  created_at    timestamptz   NOT NULL DEFAULT NOW(),
  updated_at    timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_suscripciones_tarjeta_tipo
    CHECK (tipo = 'Egreso'),
  CONSTRAINT ck_suscripciones_tarjeta_concepto
    CHECK (BTRIM(concepto) <> ''),
  CONSTRAINT ck_suscripciones_tarjeta_moneda
    CHECK (moneda IN ('ARS', 'USD')),
  CONSTRAINT ck_suscripciones_tarjeta_importe
    CHECK (importe > 0),
  CONSTRAINT ck_suscripciones_tarjeta_frecuencia
    CHECK (frecuencia = 'mensual'),
  CONSTRAINT ck_suscripciones_tarjeta_estado
    CHECK (estado IN ('activa', 'pausada', 'cancelada')),
  CONSTRAINT ck_suscripciones_tarjeta_vigencia
    CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
  CONSTRAINT uq_suscripciones_tarjeta_id_usuario_tarjeta
    UNIQUE (id, usuario_id, tarjeta_id),
  CONSTRAINT uq_suscripciones_tarjeta_recurrente
    UNIQUE (recurrente_id),
  CONSTRAINT fk_suscripciones_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_suscripciones_tarjeta_categoria
    FOREIGN KEY (categoria_id, tipo, usuario_id)
    REFERENCES categorias (id, tipo, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_suscripciones_tarjeta_recurrente
    FOREIGN KEY (recurrente_id, usuario_id)
    REFERENCES recurrentes (id, usuario_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_suscripciones_tarjeta_usuario
  ON suscripciones_tarjeta (usuario_id, estado);
CREATE INDEX IF NOT EXISTS ix_suscripciones_tarjeta_tarjeta
  ON suscripciones_tarjeta (tarjeta_id);
CREATE INDEX IF NOT EXISTS ix_suscripciones_tarjeta_categoria
  ON suscripciones_tarjeta (categoria_id);

-- 2.5 Cargos mensuales generados por las suscripciones con tarjeta.
CREATE TABLE IF NOT EXISTS cargos_suscripcion_tarjeta (
  id                uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id        uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id        uuid          NOT NULL,
  suscripcion_id    uuid          NOT NULL,
  movimiento_id     uuid          NOT NULL,
  periodo           date          NOT NULL,
  fecha_cargo       date          NOT NULL,
  fecha_vencimiento date          NOT NULL,
  importe           numeric(18,2) NOT NULL,
  moneda            char(3)       NOT NULL,
  estado            varchar(10)   NOT NULL DEFAULT 'pendiente',
  pagado_en         timestamptz,
  anulado_en        timestamptz,
  created_at        timestamptz   NOT NULL DEFAULT NOW(),
  updated_at        timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_cargos_suscripcion_tarjeta_periodo
    CHECK (EXTRACT(DAY FROM periodo) = 1),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_vencimiento
    CHECK (fecha_vencimiento >= fecha_cargo),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_importe
    CHECK (importe > 0),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_moneda
    CHECK (moneda IN ('ARS', 'USD')),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_estado
    CHECK (estado IN ('pendiente', 'pagado', 'anulado')),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_pagado_en
    CHECK (estado <> 'pagado' OR pagado_en IS NOT NULL),
  CONSTRAINT ck_cargos_suscripcion_tarjeta_anulado_en
    CHECK (estado <> 'anulado' OR anulado_en IS NOT NULL),
  CONSTRAINT uq_cargos_suscripcion_tarjeta_suscripcion_periodo
    UNIQUE (suscripcion_id, periodo),
  CONSTRAINT uq_cargos_suscripcion_tarjeta_movimiento
    UNIQUE (movimiento_id),
  CONSTRAINT fk_cargos_suscripcion_tarjeta_suscripcion
    FOREIGN KEY (suscripcion_id, usuario_id, tarjeta_id)
    REFERENCES suscripciones_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cargos_suscripcion_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_cargos_suscripcion_tarjeta_movimiento
    FOREIGN KEY (movimiento_id)
    REFERENCES movimientos (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_cargos_suscripcion_tarjeta_tarjeta_periodo
  ON cargos_suscripcion_tarjeta (tarjeta_id, periodo, estado);
CREATE INDEX IF NOT EXISTS ix_cargos_suscripcion_tarjeta_vencimiento
  ON cargos_suscripcion_tarjeta (fecha_vencimiento)
  WHERE estado = 'pendiente';

-- 2.6 Resumen mensual por tarjeta y período.
CREATE TABLE IF NOT EXISTS resumenes_tarjeta (
  id                          uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id                  uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id                  uuid          NOT NULL,
  periodo                     date          NOT NULL,
  fecha_cierre                date          NOT NULL,
  fecha_vencimiento           date          NOT NULL,
  estado                      varchar(12)   NOT NULL DEFAULT 'abierto',
  listo_banco                 boolean       NOT NULL DEFAULT FALSE,
  listo_banco_en              timestamptz,
  saldo_anterior              numeric(18,2) NOT NULL DEFAULT 0,
  consumos_ars                numeric(18,2) NOT NULL DEFAULT 0,
  consumos_usd                numeric(18,2) NOT NULL DEFAULT 0,
  suscripciones_ars           numeric(18,2) NOT NULL DEFAULT 0,
  suscripciones_usd           numeric(18,2) NOT NULL DEFAULT 0,
  cuotas_ars                  numeric(18,2) NOT NULL DEFAULT 0,
  cuotas_usd                  numeric(18,2) NOT NULL DEFAULT 0,
  pagos_ars                   numeric(18,2) NOT NULL DEFAULT 0,
  pagos_usd                   numeric(18,2) NOT NULL DEFAULT 0,
  intereses_comisiones_ars    numeric(18,2) NOT NULL DEFAULT 0,
  intereses_comisiones_usd    numeric(18,2) NOT NULL DEFAULT 0,
  saldo_cierre_ars            numeric(18,2) NOT NULL DEFAULT 0,
  saldo_cierre_usd            numeric(18,2) NOT NULL DEFAULT 0,
  pago_minimo                 numeric(18,2) NOT NULL DEFAULT 0,
  created_at                  timestamptz   NOT NULL DEFAULT NOW(),
  updated_at                  timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_resumenes_tarjeta_periodo
    CHECK (EXTRACT(DAY FROM periodo) = 1),
  CONSTRAINT ck_resumenes_tarjeta_cierre_mes
    CHECK (
      EXTRACT(YEAR FROM fecha_cierre) = EXTRACT(YEAR FROM periodo)
      AND EXTRACT(MONTH FROM fecha_cierre) = EXTRACT(MONTH FROM periodo)
    ),
  CONSTRAINT ck_resumenes_tarjeta_vencimiento
    CHECK (fecha_vencimiento > fecha_cierre),
  CONSTRAINT ck_resumenes_tarjeta_estado
    CHECK (estado IN ('abierto', 'cerrado', 'parcial', 'pagado')),
  CONSTRAINT ck_resumenes_tarjeta_importes_positivos
    CHECK (
      consumos_ars >= 0
      AND consumos_usd >= 0
      AND suscripciones_ars >= 0
      AND suscripciones_usd >= 0
      AND cuotas_ars >= 0
      AND cuotas_usd >= 0
      AND pagos_ars >= 0
      AND pagos_usd >= 0
      AND intereses_comisiones_ars >= 0
      AND intereses_comisiones_usd >= 0
      AND pago_minimo >= 0
    ),
  CONSTRAINT uq_resumenes_tarjeta_tarjeta_periodo
    UNIQUE (tarjeta_id, periodo),
  CONSTRAINT uq_resumenes_tarjeta_id_usuario_tarjeta
    UNIQUE (id, usuario_id, tarjeta_id),
  CONSTRAINT fk_resumenes_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_resumenes_tarjeta_usuario_estado
  ON resumenes_tarjeta (usuario_id, estado, fecha_vencimiento);

-- 2.7 Pagos totales o parciales del resumen/tarjeta.
CREATE TABLE IF NOT EXISTS pagos_tarjeta (
  id                uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id        uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id        uuid          NOT NULL,
  resumen_id        uuid,
  cuenta_origen_id  uuid          NOT NULL,
  transferencia_id  uuid          NOT NULL,
  fecha             date          NOT NULL,
  moneda_origen     char(3)       NOT NULL,
  importe_pagado    numeric(18,2) NOT NULL,
  moneda_aplicada   char(3)       NOT NULL,
  importe_aplicado  numeric(18,2) NOT NULL,
  tipo_cambio       numeric(18,8) NOT NULL DEFAULT 1,
  fecha_tipo_cambio date,
  created_at        timestamptz   NOT NULL DEFAULT NOW(),
  updated_at        timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_pagos_tarjeta_moneda_origen
    CHECK (moneda_origen ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_pagos_tarjeta_moneda_aplicada
    CHECK (moneda_aplicada ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_pagos_tarjeta_importe_pagado
    CHECK (importe_pagado > 0),
  CONSTRAINT ck_pagos_tarjeta_importe_aplicado
    CHECK (importe_aplicado > 0),
  CONSTRAINT ck_pagos_tarjeta_tipo_cambio
    CHECK (tipo_cambio > 0),
  CONSTRAINT ck_pagos_tarjeta_cuentas_distintas
    CHECK (cuenta_origen_id <> tarjeta_id),
  CONSTRAINT uq_pagos_tarjeta_transferencia
    UNIQUE (transferencia_id),
  CONSTRAINT fk_pagos_tarjeta_tarjeta
    FOREIGN KEY (tarjeta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pagos_tarjeta_cuenta_origen
    FOREIGN KEY (cuenta_origen_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_pagos_tarjeta_resumen
    FOREIGN KEY (resumen_id, usuario_id, tarjeta_id)
    REFERENCES resumenes_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_pagos_tarjeta_tarjeta_fecha
  ON pagos_tarjeta (tarjeta_id, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_pagos_tarjeta_resumen
  ON pagos_tarjeta (resumen_id);

-- 2.8 Conciliación del resumen con el archivo del banco y diferencias.
CREATE TABLE IF NOT EXISTS conciliaciones_tarjeta (
  id             uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id     uuid        NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id     uuid        NOT NULL,
  resumen_id     uuid        NOT NULL,
  nombre_archivo text        NOT NULL,
  formato        varchar(5)  NOT NULL,
  hash_archivo   text,
  tamano_bytes   bigint,
  estado         varchar(12) NOT NULL DEFAULT 'pendiente',
  subido_en      timestamptz NOT NULL DEFAULT NOW(),
  procesado_en   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT NOW(),
  updated_at     timestamptz NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_conciliaciones_tarjeta_nombre
    CHECK (BTRIM(nombre_archivo) <> ''),
  CONSTRAINT ck_conciliaciones_tarjeta_formato
    CHECK (formato IN ('pdf', 'csv', 'xlsx')),
  CONSTRAINT ck_conciliaciones_tarjeta_tamano
    CHECK (tamano_bytes IS NULL OR tamano_bytes >= 0),
  CONSTRAINT ck_conciliaciones_tarjeta_estado
    CHECK (estado IN ('pendiente', 'procesado', 'error')),
  CONSTRAINT uq_conciliaciones_tarjeta_id_usuario_tarjeta
    UNIQUE (id, usuario_id, tarjeta_id),
  CONSTRAINT fk_conciliaciones_tarjeta_resumen
    FOREIGN KEY (resumen_id, usuario_id, tarjeta_id)
    REFERENCES resumenes_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_conciliaciones_tarjeta_resumen
  ON conciliaciones_tarjeta (resumen_id, subido_en DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_conciliaciones_tarjeta_hash
  ON conciliaciones_tarjeta (resumen_id, hash_archivo)
  WHERE hash_archivo IS NOT NULL;

CREATE TABLE IF NOT EXISTS diferencias_conciliacion_tarjeta (
  id                   uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id           uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id           uuid          NOT NULL,
  conciliacion_id      uuid          NOT NULL,
  tipo                 varchar(30)   NOT NULL,
  referencia_tipo      varchar(20),
  referencia_id        uuid,
  descripcion          text          NOT NULL,
  importe_banco        numeric(18,2),
  moneda_banco         char(3),
  importe_registrado   numeric(18,2),
  moneda_registrada    char(3),
  estado               varchar(12)   NOT NULL DEFAULT 'pendiente',
  creada_en            timestamptz   NOT NULL DEFAULT NOW(),
  revisada_en          timestamptz,
  created_at           timestamptz   NOT NULL DEFAULT NOW(),
  updated_at           timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_diferencias_conciliacion_tipo
    CHECK (tipo IN (
      'importe_distinto', 'consumo_no_registrado', 'cuota_faltante',
      'suscripcion_faltante', 'otro'
    )),
  CONSTRAINT ck_diferencias_conciliacion_referencia_tipo
    CHECK (referencia_tipo IS NULL OR referencia_tipo IN (
      'cuota', 'suscripcion', 'cargo_suscripcion', 'compra', 'movimiento'
    )),
  CONSTRAINT ck_diferencias_conciliacion_referencia
    CHECK ((referencia_tipo IS NULL) = (referencia_id IS NULL)),
  CONSTRAINT ck_diferencias_conciliacion_descripcion
    CHECK (BTRIM(descripcion) <> ''),
  CONSTRAINT ck_diferencias_conciliacion_importe_banco
    CHECK (importe_banco IS NULL OR importe_banco >= 0),
  CONSTRAINT ck_diferencias_conciliacion_importe_registrado
    CHECK (importe_registrado IS NULL OR importe_registrado >= 0),
  CONSTRAINT ck_diferencias_conciliacion_moneda_banco
    CHECK (moneda_banco IS NULL OR moneda_banco ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_diferencias_conciliacion_moneda_registrada
    CHECK (moneda_registrada IS NULL OR moneda_registrada ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_diferencias_conciliacion_estado
    CHECK (estado IN ('pendiente', 'revisada', 'ignorada', 'resuelta')),
  CONSTRAINT fk_diferencias_conciliacion_conciliacion
    FOREIGN KEY (conciliacion_id, usuario_id, tarjeta_id)
    REFERENCES conciliaciones_tarjeta (id, usuario_id, tarjeta_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_diferencias_conciliacion_conciliacion
  ON diferencias_conciliacion_tarjeta (conciliacion_id, estado);
CREATE INDEX IF NOT EXISTS ix_diferencias_conciliacion_tarjeta
  ON diferencias_conciliacion_tarjeta (tarjeta_id, estado);

-- ---------------------------------------------------------------------------
-- 3. Funciones de apoyo de FR-15
-- ---------------------------------------------------------------------------

-- Importe de la cuota i/N: las primeras N-1 usan total/N redondeado a 2
-- decimales y la última absorbe la diferencia de centavos. El redondeo
-- numeric de PostgreSQL es half away from zero, igual que la app.
CREATE OR REPLACE FUNCTION fn_importe_cuota_tarjeta(
  p_importe_total numeric,
  p_cantidad smallint,
  p_numero smallint
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_numero < p_cantidad THEN ROUND(p_importe_total / p_cantidad, 2)
    ELSE p_importe_total - ROUND(p_importe_total / p_cantidad, 2) * (p_cantidad - 1)
  END;
$$;

-- Mes del resumen al que cae un cargo/compra según la fecha de cierre.
-- Si el mes no tiene calendario configurado, usa el último día del mes
-- como referencia editable.
CREATE OR REPLACE FUNCTION fn_periodo_resumen_tarjeta(
  p_tarjeta_id uuid,
  p_fecha date
)
RETURNS date
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_periodo date;
  v_cierre  date;
BEGIN
  v_periodo := DATE_TRUNC('month', p_fecha)::DATE;

  SELECT
    TC.fecha_cierre
    INTO v_cierre
    FROM tarjetas_calendario AS TC
   WHERE TC.tarjeta_id = p_tarjeta_id
     AND TC.periodo = v_periodo;

  IF v_cierre IS NULL THEN
    v_cierre := (v_periodo + INTERVAL '1 month - 1 day')::DATE;
  END IF;

  IF p_fecha <= v_cierre THEN
    RETURN v_periodo;
  END IF;

  RETURN (v_periodo + INTERVAL '1 month')::DATE;
END;
$$;

CREATE OR REPLACE FUNCTION fn_vencimiento_tarjeta(
  p_tarjeta_id uuid,
  p_periodo date
)
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT
    TC.fecha_vencimiento
    FROM tarjetas_calendario AS TC
   WHERE TC.tarjeta_id = p_tarjeta_id
     AND TC.periodo = p_periodo;
$$;

-- Valida que la cuenta sea una tarjeta de crédito del usuario. Si falta,
-- deja pasar para que la FK compuesta devuelva 23503. El código CM023 da
-- un mensaje claro cuando la cuenta existe pero es de otro tipo.
CREATE OR REPLACE FUNCTION fn_validar_tarjeta_credito(
  p_tarjeta_id uuid,
  p_usuario_id uuid,
  p_exigir_activa boolean DEFAULT TRUE
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_tipo      varchar(30);
  v_deleted   timestamptz;
  v_archivada timestamptz;
BEGIN
  SELECT
    CU.tipo,
    CU.deleted_at,
    CU.archivada_en
    INTO
      v_tipo,
      v_deleted,
      v_archivada
    FROM cuentas AS CU
   WHERE CU.id = p_tarjeta_id
     AND CU.usuario_id = p_usuario_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_tipo IS DISTINCT FROM 'Tarjeta de crédito' THEN
    RAISE EXCEPTION
      'La cuenta indicada no es una tarjeta de crédito'
      USING ERRCODE = 'CM023';
  END IF;

  IF v_deleted IS NOT NULL THEN
    RAISE EXCEPTION
      'La cuenta de la tarjeta está eliminada'
      USING ERRCODE = 'CM001';
  END IF;

  IF p_exigir_activa AND v_archivada IS NOT NULL THEN
    RAISE EXCEPTION
      'La tarjeta está archivada: no admite operaciones nuevas'
      USING ERRCODE = 'CM007';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Triggers de validación y sincronización
-- ---------------------------------------------------------------------------

-- 4.1 Calendario: tarjeta de crédito válida y no modificar un período que
--     ya tiene un resumen cerrado/pagado.
CREATE OR REPLACE FUNCTION trg_tarjetas_calendario_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_exigir_activa boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.fecha_cierre IS DISTINCT FROM OLD.fecha_cierre
        OR NEW.fecha_vencimiento IS DISTINCT FROM OLD.fecha_vencimiento)
       AND EXISTS (
         SELECT
           1
           FROM resumenes_tarjeta AS RE
          WHERE RE.tarjeta_id = OLD.tarjeta_id
            AND RE.periodo = OLD.periodo
            AND RE.estado <> 'abierto'
       ) THEN
      RAISE EXCEPTION
        'No se puede cambiar el calendario de un período con resumen cerrado o pagado'
        USING ERRCODE = 'CM032';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tarjetas_calendario_validar ON tarjetas_calendario;
CREATE TRIGGER trg_tarjetas_calendario_validar
BEFORE INSERT OR UPDATE ON tarjetas_calendario
FOR EACH ROW EXECUTE FUNCTION trg_tarjetas_calendario_validar();

-- 4.2 Compras: tarjeta de crédito, USD solo 1 cuota (CM024 claro), primer
--     período coherente con la fecha/cierre, y no editar total/cuotas/moneda
--     si ya hay cuotas pagadas (CM027). La nota de crédito debe ser un
--     ingreso en la misma tarjeta.
CREATE OR REPLACE FUNCTION trg_compras_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_exigir_activa boolean;
  v_periodo       date;
  v_mov_tipo      varchar(10);
  v_mov_cuenta    uuid;
  v_mov_usuario   uuid;
  v_mov_deleted   timestamptz;
  v_revisar_nota  boolean := FALSE;
  v_revisar_periodo boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  IF NEW.moneda = 'USD' AND NEW.cantidad_cuotas <> 1 THEN
    RAISE EXCEPTION
      'Una compra en USD solo permite pago único (1 cuota); no se puede cargar en % cuotas',
      NEW.cantidad_cuotas
      USING ERRCODE = 'CM024';
  END IF;

  v_revisar_periodo := TG_OP = 'INSERT';
  IF TG_OP = 'UPDATE' THEN
    v_revisar_periodo := (NEW.tarjeta_id, NEW.fecha, NEW.primer_periodo)
      IS DISTINCT FROM (OLD.tarjeta_id, OLD.fecha, OLD.primer_periodo);
  END IF;

  IF v_revisar_periodo THEN
    v_periodo := fn_periodo_resumen_tarjeta(NEW.tarjeta_id, NEW.fecha);
    IF NEW.primer_periodo IS DISTINCT FROM v_periodo THEN
      RAISE EXCEPTION
        'El primer período de la compra debe ser % según la fecha de cierre de la tarjeta',
        v_periodo
        USING ERRCODE = 'CM032';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.importe_total IS DISTINCT FROM OLD.importe_total
        OR NEW.cantidad_cuotas IS DISTINCT FROM OLD.cantidad_cuotas
        OR NEW.moneda IS DISTINCT FROM OLD.moneda)
       AND EXISTS (
         SELECT
           1
           FROM cuotas_tarjeta AS CU
          WHERE CU.compra_id = OLD.id
            AND CU.estado = 'pagada'
       ) THEN
      RAISE EXCEPTION
        'No se puede modificar una compra con cuotas pagadas: anulala y crea una nueva'
        USING ERRCODE = 'CM027';
    END IF;
  END IF;

  IF NEW.nota_credito_movimiento_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      v_revisar_nota := TRUE;
    ELSE
      v_revisar_nota := NEW.nota_credito_movimiento_id IS DISTINCT FROM OLD.nota_credito_movimiento_id;
    END IF;
  END IF;

  IF v_revisar_nota THEN
    SELECT
      MO.tipo,
      MO.cuenta_id,
      MO.usuario_id,
      MO.deleted_at
      INTO
        v_mov_tipo,
        v_mov_cuenta,
        v_mov_usuario,
        v_mov_deleted
      FROM movimientos AS MO
     WHERE MO.id = NEW.nota_credito_movimiento_id;

    IF FOUND
       AND (v_mov_tipo <> 'Ingreso'
            OR v_mov_cuenta <> NEW.tarjeta_id
            OR v_mov_usuario <> NEW.usuario_id
            OR v_mov_deleted IS NOT NULL) THEN
      RAISE EXCEPTION
        'La nota de crédito debe ser un movimiento de ingreso activo en la misma tarjeta'
        USING ERRCODE = 'CM029';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compras_tarjeta_validar ON compras_tarjeta;
CREATE TRIGGER trg_compras_tarjeta_validar
BEFORE INSERT OR UPDATE ON compras_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_compras_tarjeta_validar();

-- 4.3 Trigger diferido: una compra activa debe tener exactamente N cuotas
--     generadas y la suma debe ser igual al total (AC-15.1 y AC-15.2).
CREATE OR REPLACE FUNCTION trg_compras_tarjeta_cuotas_completas()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cantidad int;
  v_suma     numeric(18,2);
BEGIN
  IF NEW.estado = 'anulada' THEN
    RETURN NEW;
  END IF;

  SELECT
    COUNT(CU.id)::INT,
    COALESCE(SUM(CU.importe), 0)::NUMERIC(18,2)
    INTO
      v_cantidad,
      v_suma
    FROM cuotas_tarjeta AS CU
   WHERE CU.compra_id = NEW.id;

  IF v_cantidad <> NEW.cantidad_cuotas THEN
    RAISE EXCEPTION
      'La compra debe tener exactamente % cuotas generadas (tiene %)',
      NEW.cantidad_cuotas, v_cantidad
      USING ERRCODE = 'CM026';
  END IF;

  IF v_suma <> NEW.importe_total THEN
    RAISE EXCEPTION
      'La suma de las cuotas (%) debe ser igual al total de la compra (%)',
      v_suma, NEW.importe_total
      USING ERRCODE = 'CM026';
  END IF;

  IF EXISTS (
    SELECT
      1
      FROM cuotas_tarjeta AS CU
     WHERE CU.compra_id = NEW.id
       AND CU.importe IS DISTINCT FROM fn_importe_cuota_tarjeta(
         NEW.importe_total, NEW.cantidad_cuotas, CU.numero
       )
  ) THEN
    RAISE EXCEPTION
      'Los importes de las cuotas no respetan el reparto: la última debe absorber la diferencia de centavos'
      USING ERRCODE = 'CM025';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compras_tarjeta_cuotas_completas ON compras_tarjeta;
CREATE CONSTRAINT TRIGGER trg_compras_tarjeta_cuotas_completas
AFTER INSERT OR UPDATE ON compras_tarjeta
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_compras_tarjeta_cuotas_completas();

-- 4.4 Cuotas: importe exacto (AC-15.2), secuencia de período, movimiento de
--     egreso coherente, y protección de cuotas pagadas (AC-15.8).
CREATE OR REPLACE FUNCTION trg_cuotas_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_total       numeric(18,2);
  v_cantidad    smallint;
  v_moneda      char(3);
  v_categoria   uuid;
  v_primer      date;
  v_estado      varchar(10);
  v_periodo     date;
  v_esperado    numeric;
  v_mov_tipo    varchar(10);
  v_mov_cuenta  uuid;
  v_mov_usuario uuid;
  v_mov_importe numeric(18,2);
  v_mov_moneda  char(3);
  v_mov_cat     uuid;
  v_mov_fecha   date;
  v_mov_deleted timestamptz;
  v_exigir_activa boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.estado = 'pagada' THEN
      IF NEW.importe IS DISTINCT FROM OLD.importe
         OR NEW.numero IS DISTINCT FROM OLD.numero
         OR NEW.periodo IS DISTINCT FROM OLD.periodo
         OR NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id
         OR NEW.compra_id IS DISTINCT FROM OLD.compra_id
         OR NEW.movimiento_id IS DISTINCT FROM OLD.movimiento_id THEN
        RAISE EXCEPTION
          'No se puede modificar una cuota pagada: anula la compra y genera una nota de crédito'
          USING ERRCODE = 'CM028';
      END IF;

      IF NEW.estado = 'anulada' THEN
        RAISE EXCEPTION
          'Una cuota pagada no se anula: se revierte con una nota de crédito'
          USING ERRCODE = 'CM028';
      END IF;
    END IF;
  END IF;

  SELECT
    CO.importe_total,
    CO.cantidad_cuotas,
    CO.moneda,
    CO.categoria_id,
    CO.primer_periodo,
    CO.estado
    INTO
      v_total,
      v_cantidad,
      v_moneda,
      v_categoria,
      v_primer,
      v_estado
    FROM compras_tarjeta AS CO
   WHERE CO.id = NEW.compra_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.numero < 1 OR NEW.numero > v_cantidad THEN
    RAISE EXCEPTION
      'El número de cuota debe estar entre 1 y %',
      v_cantidad
      USING ERRCODE = 'CM033';
  END IF;

  v_periodo := (v_primer + MAKE_INTERVAL(months => (NEW.numero - 1)::INT))::DATE;
  IF NEW.periodo IS DISTINCT FROM v_periodo THEN
    RAISE EXCEPTION
      'El período de la cuota % debe ser %',
      NEW.numero, v_periodo
      USING ERRCODE = 'CM033';
  END IF;

  v_esperado := fn_importe_cuota_tarjeta(v_total, v_cantidad, NEW.numero);
  IF NEW.importe IS DISTINCT FROM v_esperado THEN
    RAISE EXCEPTION
      'El importe de la cuota % debe ser % (la última absorbe los centavos del total %)',
      NEW.numero, v_esperado, v_total
      USING ERRCODE = 'CM025';
  END IF;

  IF TG_OP = 'INSERT' AND v_estado = 'anulada' THEN
    RAISE EXCEPTION
      'No se pueden agregar cuotas a una compra anulada'
      USING ERRCODE = 'CM027';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;

  PERFORM fn_validar_tarjeta_credito(
    NEW.tarjeta_id,
    NEW.usuario_id,
    v_exigir_activa
  );

  SELECT
    MO.tipo,
    MO.cuenta_id,
    MO.usuario_id,
    MO.importe,
    MO.moneda,
    MO.categoria_id,
    MO.fecha,
    MO.deleted_at
    INTO
      v_mov_tipo,
      v_mov_cuenta,
      v_mov_usuario,
      v_mov_importe,
      v_mov_moneda,
      v_mov_cat,
      v_mov_fecha,
      v_mov_deleted
    FROM movimientos AS MO
   WHERE MO.id = NEW.movimiento_id;

  IF FOUND
     AND (v_mov_tipo <> 'Egreso'
          OR v_mov_cuenta <> NEW.tarjeta_id
          OR v_mov_usuario <> NEW.usuario_id
          OR v_mov_importe <> NEW.importe
          OR v_mov_moneda <> v_moneda
          OR v_mov_cat <> v_categoria
          OR v_mov_deleted IS NOT NULL
          OR DATE_TRUNC('month', v_mov_fecha) <> DATE_TRUNC('month', NEW.fecha_vencimiento)) THEN
    RAISE EXCEPTION
      'La cuota debe estar respaldada por un movimiento de egreso en la tarjeta, de su categoría y moneda, imputado al mes de vencimiento'
      USING ERRCODE = 'CM029';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_validar ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_validar
BEFORE INSERT OR UPDATE ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cuotas_tarjeta_validar();

-- Sincroniza el estado del movimiento cuando una cuota pasa a pagada,
-- vuelve a pendiente o se anula. El borrado de cuotas pendientes se maneja
-- en el trigger de DELETE.
CREATE OR REPLACE FUNCTION trg_cuotas_tarjeta_estado_movimiento()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_era_pagada boolean := FALSE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_era_pagada := OLD.estado = 'pagada';
  END IF;

  IF NEW.estado = 'pagada' AND NOT v_era_pagada THEN
    UPDATE movimientos AS MO
       SET estado = 1,
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id
       AND MO.estado <> 1
       AND MO.fecha <= CURRENT_DATE;
  ELSIF NEW.estado = 'pendiente' AND v_era_pagada THEN
    UPDATE movimientos AS MO
       SET estado = 0,
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id;
  ELSIF NEW.estado = 'anulada' THEN
    UPDATE movimientos AS MO
       SET estado = 0,
           deleted_at = COALESCE(MO.deleted_at, NOW()),
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_estado_movimiento ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_estado_movimiento
AFTER INSERT OR UPDATE OF estado ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cuotas_tarjeta_estado_movimiento();

-- No se borra una cuota pagada; solo se pueden eliminar cuotas pendientes
-- de una compra anulada (AC-15.8). El movimiento pendiente queda con
-- deleted_at para no dejar rastro operativo.
CREATE OR REPLACE FUNCTION trg_cuotas_tarjeta_borrar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_estado_compra varchar(10);
BEGIN
  IF CURRENT_SETTING('cierremes.eliminando_cuenta', TRUE) = OLD.usuario_id::TEXT THEN
    RETURN OLD;
  END IF;

  IF OLD.estado = 'pagada' THEN
    RAISE EXCEPTION
      'No se puede borrar una cuota pagada: anula la compra y genera una nota de crédito'
      USING ERRCODE = 'CM028';
  END IF;

  SELECT
    CO.estado
    INTO v_estado_compra
    FROM compras_tarjeta AS CO
   WHERE CO.id = OLD.compra_id;

  IF v_estado_compra IS DISTINCT FROM 'anulada' THEN
    RAISE EXCEPTION
      'Solo se pueden eliminar cuotas pendientes de una compra anulada'
      USING ERRCODE = 'CM028';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_borrar ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_borrar
BEFORE DELETE ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cuotas_tarjeta_borrar();

CREATE OR REPLACE FUNCTION trg_cuotas_tarjeta_movimiento_borrado()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE movimientos AS MO
     SET estado = 0,
         deleted_at = COALESCE(MO.deleted_at, NOW()),
         updated_at = NOW()
   WHERE MO.id = OLD.movimiento_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_movimiento_borrado ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_movimiento_borrado
AFTER DELETE ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cuotas_tarjeta_movimiento_borrado();

-- 4.5 Suscripciones con tarjeta: tarjeta de crédito y vínculo coherente con
--     el recurrente mensual de FR-06, si se informa.
CREATE OR REPLACE FUNCTION trg_suscripciones_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_recurrente_tipo     varchar(10);
  v_recurrente_cuenta   uuid;
  v_recurrente_frec     varchar(10);
  v_exigir_activa       boolean;
  v_revisar_recurrente  boolean := FALSE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  IF NEW.recurrente_id IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      v_revisar_recurrente := TRUE;
    ELSE
      v_revisar_recurrente := NEW.recurrente_id IS DISTINCT FROM OLD.recurrente_id
        OR NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
    END IF;
  END IF;

  IF v_revisar_recurrente THEN
    SELECT
      RE.tipo,
      RE.cuenta_id,
      RE.frecuencia
      INTO
        v_recurrente_tipo,
        v_recurrente_cuenta,
        v_recurrente_frec
      FROM recurrentes AS RE
     WHERE RE.id = NEW.recurrente_id
       AND RE.usuario_id = NEW.usuario_id;

    IF FOUND
       AND (v_recurrente_tipo <> 'Egreso'
            OR v_recurrente_cuenta <> NEW.tarjeta_id
            OR v_recurrente_frec <> 'mensual') THEN
      RAISE EXCEPTION
        'La suscripción vinculada debe ser un recurrente mensual de egreso de la misma tarjeta'
        USING ERRCODE = 'CM034';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_suscripciones_tarjeta_validar ON suscripciones_tarjeta;
CREATE TRIGGER trg_suscripciones_tarjeta_validar
BEFORE INSERT OR UPDATE ON suscripciones_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_suscripciones_tarjeta_validar();

-- 4.6 Cargos de suscripción: período según cierre, vencimiento del
--     calendario y movimiento de egreso coherente.
CREATE OR REPLACE FUNCTION trg_cargos_suscripcion_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_suscripcion_moneda char(3);
  v_suscripcion_cat    uuid;
  v_suscripcion_estado varchar(10);
  v_periodo            date;
  v_vencimiento        date;
  v_mov_tipo           varchar(10);
  v_mov_cuenta         uuid;
  v_mov_usuario        uuid;
  v_mov_importe        numeric(18,2);
  v_mov_moneda         char(3);
  v_mov_cat            uuid;
  v_mov_fecha          date;
  v_mov_deleted        timestamptz;
  v_exigir_activa      boolean;
  v_revisar_periodo    boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.estado = 'pagado' THEN
      IF NEW.importe IS DISTINCT FROM OLD.importe
         OR NEW.periodo IS DISTINCT FROM OLD.periodo
         OR NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id
         OR NEW.suscripcion_id IS DISTINCT FROM OLD.suscripcion_id
         OR NEW.movimiento_id IS DISTINCT FROM OLD.movimiento_id THEN
        RAISE EXCEPTION
          'No se puede modificar un cargo de suscripción ya pagado'
          USING ERRCODE = 'CM028';
      END IF;
    END IF;
  END IF;

  SELECT
    SU.moneda,
    SU.categoria_id,
    SU.estado
    INTO
      v_suscripcion_moneda,
      v_suscripcion_cat,
      v_suscripcion_estado
    FROM suscripciones_tarjeta AS SU
   WHERE SU.id = NEW.suscripcion_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.moneda IS DISTINCT FROM v_suscripcion_moneda THEN
    RAISE EXCEPTION
      'La moneda del cargo debe coincidir con la moneda de la suscripción'
      USING ERRCODE = 'CM029';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  v_revisar_periodo := TG_OP = 'INSERT';
  IF TG_OP = 'UPDATE' THEN
    v_revisar_periodo := (NEW.tarjeta_id, NEW.fecha_cargo, NEW.periodo)
      IS DISTINCT FROM (OLD.tarjeta_id, OLD.fecha_cargo, OLD.periodo);
  END IF;

  IF v_revisar_periodo THEN
    v_periodo := fn_periodo_resumen_tarjeta(NEW.tarjeta_id, NEW.fecha_cargo);
    IF NEW.periodo IS DISTINCT FROM v_periodo THEN
      RAISE EXCEPTION
        'El período del cargo de suscripción debe ser % según la fecha de cierre de la tarjeta',
        v_periodo
        USING ERRCODE = 'CM032';
    END IF;
  END IF;

  v_vencimiento := fn_vencimiento_tarjeta(NEW.tarjeta_id, NEW.periodo);
  IF v_vencimiento IS NOT NULL AND NEW.fecha_vencimiento IS DISTINCT FROM v_vencimiento THEN
    RAISE EXCEPTION
      'El vencimiento del cargo debe coincidir con el calendario de la tarjeta (%)',
      v_vencimiento
      USING ERRCODE = 'CM032';
  END IF;

  SELECT
    MO.tipo,
    MO.cuenta_id,
    MO.usuario_id,
    MO.importe,
    MO.moneda,
    MO.categoria_id,
    MO.fecha,
    MO.deleted_at
    INTO
      v_mov_tipo,
      v_mov_cuenta,
      v_mov_usuario,
      v_mov_importe,
      v_mov_moneda,
      v_mov_cat,
      v_mov_fecha,
      v_mov_deleted
    FROM movimientos AS MO
   WHERE MO.id = NEW.movimiento_id;

  IF FOUND
     AND (v_mov_tipo <> 'Egreso'
          OR v_mov_cuenta <> NEW.tarjeta_id
          OR v_mov_usuario <> NEW.usuario_id
          OR v_mov_importe <> NEW.importe
          OR v_mov_moneda <> NEW.moneda
          OR v_mov_cat <> v_suscripcion_cat
          OR v_mov_deleted IS NOT NULL
          OR DATE_TRUNC('month', v_mov_fecha) <> DATE_TRUNC('month', NEW.fecha_vencimiento)) THEN
    RAISE EXCEPTION
      'El cargo debe estar respaldado por un movimiento de egreso en la tarjeta, de la categoría y moneda de la suscripción, imputado al mes de vencimiento'
      USING ERRCODE = 'CM029';
  END IF;

  IF TG_OP = 'INSERT' AND v_suscripcion_estado = 'cancelada' THEN
    RAISE EXCEPTION
      'No se pueden generar cargos de una suscripción cancelada'
      USING ERRCODE = 'CM034';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cargos_suscripcion_tarjeta_validar ON cargos_suscripcion_tarjeta;
CREATE TRIGGER trg_cargos_suscripcion_tarjeta_validar
BEFORE INSERT OR UPDATE ON cargos_suscripcion_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cargos_suscripcion_tarjeta_validar();

CREATE OR REPLACE FUNCTION trg_cargos_suscripcion_tarjeta_estado_movimiento()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_era_pagado boolean := FALSE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_era_pagado := OLD.estado = 'pagado';
  END IF;

  IF NEW.estado = 'pagado' AND NOT v_era_pagado THEN
    UPDATE movimientos AS MO
       SET estado = 1,
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id
       AND MO.estado <> 1
       AND MO.fecha <= CURRENT_DATE;
  ELSIF NEW.estado = 'pendiente' AND v_era_pagado THEN
    UPDATE movimientos AS MO
       SET estado = 0,
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id;
  ELSIF NEW.estado = 'anulado' THEN
    UPDATE movimientos AS MO
       SET estado = 0,
           deleted_at = COALESCE(MO.deleted_at, NOW()),
           updated_at = NOW()
     WHERE MO.id = NEW.movimiento_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cargos_suscripcion_tarjeta_estado_movimiento ON cargos_suscripcion_tarjeta;
CREATE TRIGGER trg_cargos_suscripcion_tarjeta_estado_movimiento
AFTER INSERT OR UPDATE OF estado ON cargos_suscripcion_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cargos_suscripcion_tarjeta_estado_movimiento();

CREATE OR REPLACE FUNCTION trg_cargos_suscripcion_tarjeta_borrar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF CURRENT_SETTING('cierremes.eliminando_cuenta', TRUE) = OLD.usuario_id::TEXT THEN
    RETURN OLD;
  END IF;

  IF OLD.estado = 'pagado' THEN
    RAISE EXCEPTION
      'No se puede borrar un cargo de suscripción pagado'
      USING ERRCODE = 'CM028';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cargos_suscripcion_tarjeta_borrar ON cargos_suscripcion_tarjeta;
CREATE TRIGGER trg_cargos_suscripcion_tarjeta_borrar
BEFORE DELETE ON cargos_suscripcion_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cargos_suscripcion_tarjeta_borrar();

DROP TRIGGER IF EXISTS trg_cargos_suscripcion_tarjeta_movimiento_borrado ON cargos_suscripcion_tarjeta;
CREATE TRIGGER trg_cargos_suscripcion_tarjeta_movimiento_borrado
AFTER DELETE ON cargos_suscripcion_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_cuotas_tarjeta_movimiento_borrado();

-- 4.7 Resumen: tarjeta de crédito, fechas coherentes con el calendario si
--     existe y no modificar importes de un resumen ya pagado.
CREATE OR REPLACE FUNCTION trg_resumenes_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cal_cierre      date;
  v_cal_vencimiento date;
  v_exigir_activa   boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  SELECT
    TC.fecha_cierre,
    TC.fecha_vencimiento
    INTO
      v_cal_cierre,
      v_cal_vencimiento
    FROM tarjetas_calendario AS TC
   WHERE TC.tarjeta_id = NEW.tarjeta_id
     AND TC.periodo = NEW.periodo;

  IF FOUND
     AND (NEW.fecha_cierre IS DISTINCT FROM v_cal_cierre
          OR NEW.fecha_vencimiento IS DISTINCT FROM v_cal_vencimiento) THEN
    RAISE EXCEPTION
      'Las fechas del resumen deben coincidir con el calendario configurado para el período'
      USING ERRCODE = 'CM032';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.estado = 'pagado' THEN
      IF NEW.saldo_anterior IS DISTINCT FROM OLD.saldo_anterior
         OR NEW.consumos_ars IS DISTINCT FROM OLD.consumos_ars
         OR NEW.consumos_usd IS DISTINCT FROM OLD.consumos_usd
         OR NEW.suscripciones_ars IS DISTINCT FROM OLD.suscripciones_ars
         OR NEW.suscripciones_usd IS DISTINCT FROM OLD.suscripciones_usd
         OR NEW.cuotas_ars IS DISTINCT FROM OLD.cuotas_ars
         OR NEW.cuotas_usd IS DISTINCT FROM OLD.cuotas_usd
         OR NEW.pagos_ars IS DISTINCT FROM OLD.pagos_ars
         OR NEW.pagos_usd IS DISTINCT FROM OLD.pagos_usd
         OR NEW.intereses_comisiones_ars IS DISTINCT FROM OLD.intereses_comisiones_ars
         OR NEW.intereses_comisiones_usd IS DISTINCT FROM OLD.intereses_comisiones_usd
         OR NEW.saldo_cierre_ars IS DISTINCT FROM OLD.saldo_cierre_ars
         OR NEW.saldo_cierre_usd IS DISTINCT FROM OLD.saldo_cierre_usd
         OR NEW.pago_minimo IS DISTINCT FROM OLD.pago_minimo THEN
        RAISE EXCEPTION
          'No se pueden modificar los importes de un resumen ya pagado'
          USING ERRCODE = 'CM032';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_resumenes_tarjeta_validar ON resumenes_tarjeta;
CREATE TRIGGER trg_resumenes_tarjeta_validar
BEFORE INSERT OR UPDATE ON resumenes_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_resumenes_tarjeta_validar();

-- 4.8 Pagos: cuenta origen y monedas coherentes, tipo de cambio registrado
--     al pagar (AC-15.14) y vínculo con transferencia interna completa.
CREATE OR REPLACE FUNCTION trg_pagos_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_origen_moneda  char(3);
  v_origen_deleted timestamptz;
  v_origen_archiv  timestamptz;
  v_exigir_activa  boolean;
  v_cambio_origen  boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_exigir_activa := TRUE;
    v_cambio_origen := TRUE;
  ELSE
    v_exigir_activa := NEW.tarjeta_id IS DISTINCT FROM OLD.tarjeta_id;
    v_cambio_origen := NEW.cuenta_origen_id IS DISTINCT FROM OLD.cuenta_origen_id;
  END IF;
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, v_exigir_activa);

  SELECT
    CU.moneda,
    CU.deleted_at,
    CU.archivada_en
    INTO
      v_origen_moneda,
      v_origen_deleted,
      v_origen_archiv
    FROM cuentas AS CU
   WHERE CU.id = NEW.cuenta_origen_id
     AND CU.usuario_id = NEW.usuario_id;

  IF FOUND THEN
    IF v_origen_deleted IS NOT NULL THEN
      RAISE EXCEPTION
        'La cuenta de origen está eliminada'
        USING ERRCODE = 'CM001';
    END IF;

    IF v_cambio_origen AND v_origen_archiv IS NOT NULL THEN
      RAISE EXCEPTION
        'La cuenta de origen está archivada: no admite pagos nuevos'
        USING ERRCODE = 'CM007';
    END IF;

    IF NEW.moneda_origen IS DISTINCT FROM v_origen_moneda THEN
      RAISE EXCEPTION
        'La moneda del pago debe coincidir con la moneda de la cuenta de origen'
        USING ERRCODE = 'CM030';
    END IF;
  END IF;

  IF NEW.moneda_aplicada NOT IN ('ARS', 'USD') THEN
    RAISE EXCEPTION
      'El pago solo puede cancelar deuda en ARS o USD'
      USING ERRCODE = 'CM030';
  END IF;

  IF NEW.moneda_origen = NEW.moneda_aplicada THEN
    IF NEW.tipo_cambio <> 1 THEN
      RAISE EXCEPTION
        'Cuando el pago y la tarjeta tienen la misma moneda, el tipo de cambio debe ser 1'
        USING ERRCODE = 'CM030';
    END IF;
  ELSE
    IF NEW.fecha_tipo_cambio IS NULL THEN
      RAISE EXCEPTION
        'Un pago entre monedas distintas debe registrar la fecha del tipo de cambio'
        USING ERRCODE = 'CM030';
    END IF;

    IF NEW.moneda_origen = 'ARS' AND NEW.moneda_aplicada = 'USD'
       AND ROUND(NEW.importe_pagado / NEW.tipo_cambio, 2) <> NEW.importe_aplicado THEN
      RAISE EXCEPTION
        'El importe aplicado en USD no coincide con el importe pagado en ARS y el tipo de cambio'
        USING ERRCODE = 'CM030';
    ELSIF NEW.moneda_origen = 'USD' AND NEW.moneda_aplicada = 'ARS'
          AND ROUND(NEW.importe_pagado * NEW.tipo_cambio, 2) <> NEW.importe_aplicado THEN
      RAISE EXCEPTION
        'El importe aplicado en ARS no coincide con el importe pagado en USD y el tipo de cambio'
        USING ERRCODE = 'CM030';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pagos_tarjeta_validar ON pagos_tarjeta;
CREATE TRIGGER trg_pagos_tarjeta_validar
BEFORE INSERT OR UPDATE ON pagos_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_pagos_tarjeta_validar();

CREATE OR REPLACE FUNCTION trg_pagos_tarjeta_transferencia()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT
      1
      FROM movimientos AS EG
      INNER JOIN movimientos AS IG ON IG.transferencia_id = EG.transferencia_id
     WHERE IG.transferencia_tipo = EG.transferencia_tipo
       AND EG.transferencia_id = NEW.transferencia_id
       AND EG.transferencia_tipo = 'interna'
       AND EG.usuario_id = NEW.usuario_id
       AND IG.usuario_id = NEW.usuario_id
       AND EG.tipo = 'Egreso'
       AND IG.tipo = 'Ingreso'
       AND EG.cuenta_id = NEW.cuenta_origen_id
       AND IG.cuenta_id = NEW.tarjeta_id
       AND EG.importe = NEW.importe_pagado
       AND EG.moneda = NEW.moneda_origen
       AND IG.importe = NEW.importe_aplicado
       AND IG.moneda = NEW.moneda_aplicada
       AND EG.fecha = NEW.fecha
       AND IG.fecha = NEW.fecha
       AND EG.estado = 1
       AND IG.estado = 1
       AND EG.deleted_at IS NULL
       AND IG.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION
      'El pago debe estar respaldado por una transferencia interna completa: egreso en la cuenta origen e ingreso en la tarjeta'
      USING ERRCODE = 'CM031';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pagos_tarjeta_transferencia ON pagos_tarjeta;
CREATE CONSTRAINT TRIGGER trg_pagos_tarjeta_transferencia
AFTER INSERT OR UPDATE ON pagos_tarjeta
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_pagos_tarjeta_transferencia();

-- 4.9 Conciliaciones: el resumen debe ser de la misma tarjeta y usuario
--     (la FK compuesta ya lo garantiza) y el formato está en el CHECK.
CREATE OR REPLACE FUNCTION trg_conciliaciones_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, FALSE);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_conciliaciones_tarjeta_validar ON conciliaciones_tarjeta;
CREATE TRIGGER trg_conciliaciones_tarjeta_validar
BEFORE INSERT OR UPDATE ON conciliaciones_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_conciliaciones_tarjeta_validar();

-- ---------------------------------------------------------------------------
-- 5. Permitir movimientos en ARS/USD sobre tarjetas de crédito
--    La tarjeta puede tener consumos en ambas monedas (cuotas ARS y USD en
--    el mismo resumen). Para las cuentas que no son tarjeta se mantiene la
--    regla CM020: la moneda del movimiento es siempre la de su cuenta.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_moneda_cuenta()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_moneda char(3);
  v_tipo   varchar(30);
BEGIN
  SELECT
    CU.moneda,
    CU.tipo
    INTO
      v_moneda,
      v_tipo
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

  IF NEW.moneda IS DISTINCT FROM v_moneda
     AND NOT (v_tipo = 'Tarjeta de crédito' AND NEW.moneda IN ('ARS', 'USD')) THEN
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
-- 6. Vista de previsualización de cuotas por terminar (AC-15.15)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_cuotas_por_terminar AS
SELECT
  CO.id AS compra_id,
  CO.usuario_id,
  CO.tarjeta_id,
  CO.comercio,
  CO.categoria_id,
  CO.moneda,
  CO.importe_total,
  CO.cantidad_cuotas,
  COUNT(CU.id) FILTER (WHERE CU.estado = 'pendiente')::INT AS cuotas_restantes,
  COUNT(CU.id) FILTER (WHERE CU.estado = 'pagada')::INT AS cuotas_pagadas,
  MIN(CU.fecha_vencimiento) FILTER (WHERE CU.estado = 'pendiente') AS proximo_vencimiento,
  MAX(CU.fecha_vencimiento) AS fecha_ultima_cuota,
  MAX(CU.numero) AS ultima_cuota_numero,
  CO.created_at,
  CO.updated_at
FROM compras_tarjeta AS CO
INNER JOIN cuotas_tarjeta AS CU ON CU.compra_id = CO.id
WHERE CO.estado = 'activa'
GROUP BY
  CO.id,
  CO.usuario_id,
  CO.tarjeta_id,
  CO.comercio,
  CO.categoria_id,
  CO.moneda,
  CO.importe_total,
  CO.cantidad_cuotas,
  CO.created_at,
  CO.updated_at
HAVING COUNT(CU.id) FILTER (WHERE CU.estado = 'pendiente') > 0;

COMMENT ON VIEW vw_cuotas_por_terminar IS
  'FR-15 AC-15.15: compras activas con cuotas pendientes, cuántas restan y fecha de la última cuota.';

-- ---------------------------------------------------------------------------
-- 6.1 Vistas de cargos y deuda
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_cargos_tarjeta AS
SELECT
  CU.id,
  'cuota'::VARCHAR(12) AS origen,
  CU.usuario_id,
  CU.tarjeta_id,
  CU.movimiento_id,
  CU.periodo,
  CU.fecha_vencimiento,
  CO.moneda,
  CU.importe,
  CU.estado::VARCHAR(10) AS estado
FROM cuotas_tarjeta AS CU
INNER JOIN compras_tarjeta AS CO ON CO.id = CU.compra_id
WHERE CU.estado <> 'anulada'
UNION ALL
SELECT
  CS.id,
  'suscripcion'::VARCHAR(12) AS origen,
  CS.usuario_id,
  CS.tarjeta_id,
  CS.movimiento_id,
  CS.periodo,
  CS.fecha_vencimiento,
  CS.moneda,
  CS.importe,
  CASE CS.estado WHEN 'pagado' THEN 'pagada' ELSE 'pendiente' END::VARCHAR(10) AS estado
FROM cargos_suscripcion_tarjeta AS CS
WHERE CS.estado <> 'anulado';

-- deuda > 0 se debe; deuda < 0 es saldo a favor. Incluye cuotas futuras.
CREATE OR REPLACE VIEW vw_deuda_tarjeta AS
WITH monedas AS (
  SELECT
    CU.id AS tarjeta_id,
    CU.moneda
  FROM cuentas AS CU
  WHERE CU.tipo = 'Tarjeta de crédito'
  UNION
  SELECT
    MO.cuenta_id,
    MO.moneda
  FROM movimientos AS MO
  INNER JOIN cuentas AS CU ON CU.id = MO.cuenta_id
  WHERE CU.tipo = 'Tarjeta de crédito'
    AND MO.deleted_at IS NULL
),
totales AS (
  SELECT
    MS.cuenta_id AS tarjeta_id,
    MS.moneda,
    COALESCE(SUM(MS.importe_firmado) FILTER (WHERE MS.estado = 1), 0) AS registrado,
    COALESCE(SUM(MS.importe) FILTER (WHERE MS.estado = 0 AND CG.movimiento_id IS NOT NULL), 0) AS pendiente
  FROM vw_movimientos_saldo AS MS
  LEFT JOIN LATERAL (
    SELECT
      CT.movimiento_id
    FROM vw_cargos_tarjeta AS CT
    WHERE CT.movimiento_id = MS.id
    LIMIT 1
  ) AS CG ON TRUE
  WHERE MS.deleted_at IS NULL
  GROUP BY
    MS.cuenta_id,
    MS.moneda
),
deuda AS (
  SELECT
    CU.usuario_id,
    CU.id AS tarjeta_id,
    MN.moneda,
    (
      COALESCE(TT.pendiente, 0)
      - COALESCE(TT.registrado, 0)
      - CASE WHEN MN.moneda = CU.moneda THEN CU.saldo_inicial ELSE 0 END
    )::NUMERIC(18,2) AS deuda,
    CASE WHEN MN.moneda = CU.moneda THEN CU.limite_credito END AS limite_credito
  FROM monedas AS MN
  INNER JOIN cuentas AS CU ON CU.id = MN.tarjeta_id
  LEFT JOIN totales AS TT ON TT.tarjeta_id = MN.tarjeta_id AND TT.moneda = MN.moneda
  WHERE CU.deleted_at IS NULL
)
SELECT
  DE.usuario_id,
  DE.tarjeta_id,
  DE.moneda,
  DE.deuda,
  DE.limite_credito,
  (DE.limite_credito - DE.deuda)::NUMERIC(18,2) AS disponible
FROM deuda AS DE;

-- ---------------------------------------------------------------------------
-- 6.2 El calendario manda sobre lo pendiente del mes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_tarjetas_calendario_sincronizar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE resumenes_tarjeta AS RE
     SET fecha_cierre = NEW.fecha_cierre,
         fecha_vencimiento = NEW.fecha_vencimiento,
         updated_at = NOW()
   WHERE RE.tarjeta_id = NEW.tarjeta_id
     AND RE.periodo = NEW.periodo
     AND RE.estado = 'abierto';

  -- Primero el movimiento: la validación de la cuota exige el mismo mes.
  UPDATE movimientos AS MO
     SET fecha = NEW.fecha_vencimiento,
         updated_at = NOW()
   WHERE MO.estado = 0
     AND MO.deleted_at IS NULL
     AND MO.id IN (
       SELECT
         CT.movimiento_id
         FROM vw_cargos_tarjeta AS CT
        WHERE CT.tarjeta_id = NEW.tarjeta_id
          AND CT.periodo = NEW.periodo
          AND CT.estado = 'pendiente'
     );

  UPDATE cuotas_tarjeta AS CU
     SET fecha_vencimiento = NEW.fecha_vencimiento,
         updated_at = NOW()
   WHERE CU.tarjeta_id = NEW.tarjeta_id
     AND CU.periodo = NEW.periodo
     AND CU.estado = 'pendiente';

  UPDATE cargos_suscripcion_tarjeta AS CS
     SET fecha_vencimiento = NEW.fecha_vencimiento,
         updated_at = NOW()
   WHERE CS.tarjeta_id = NEW.tarjeta_id
     AND CS.periodo = NEW.periodo
     AND CS.estado = 'pendiente';

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tarjetas_calendario_sincronizar ON tarjetas_calendario;
CREATE TRIGGER trg_tarjetas_calendario_sincronizar
AFTER INSERT OR UPDATE ON tarjetas_calendario
FOR EACH ROW EXECUTE FUNCTION trg_tarjetas_calendario_sincronizar();

-- ---------------------------------------------------------------------------
-- 6.3 Movimientos generados por cuotas/cargos: solo se cambian desde ellos
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_tarjeta_protegido()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (
       (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
       OR (NEW.importe, NEW.cuenta_id, NEW.moneda, NEW.tipo, NEW.categoria_id)
          IS DISTINCT FROM (OLD.importe, OLD.cuenta_id, OLD.moneda, OLD.tipo, OLD.categoria_id)
     )
     AND EXISTS (
       SELECT
         1
         FROM vw_cargos_tarjeta AS CT
        WHERE CT.movimiento_id = OLD.id
     ) THEN
    RAISE EXCEPTION
      'El movimiento pertenece a una cuota o suscripción de tarjeta: modificalo desde la tarjeta'
      USING ERRCODE = 'CM029';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_tarjeta_protegido ON movimientos;
CREATE TRIGGER trg_movimientos_tarjeta_protegido
BEFORE UPDATE ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_tarjeta_protegido();

-- ---------------------------------------------------------------------------
-- 6.4 El saldo de una cuenta suma solo su moneda
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recalcular_saldos_cuentas(p_cuentas uuid[])
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_cuenta uuid;
BEGIN
  IF p_cuentas IS NULL OR COALESCE(ARRAY_LENGTH(p_cuentas, 1), 0) = 0 THEN
    RETURN;
  END IF;

  -- Bloquea todas las cuentas afectadas en orden fijo: así el UPDATE siguiente
  -- toma una foto nueva y una transacción concurrente espera y ve lo confirmado,
  -- sin pisar el saldo ni interbloquearse con otra que toque las mismas cuentas.
  PERFORM 1
    FROM cuentas AS CU
   WHERE CU.id = ANY(p_cuentas)
   ORDER BY CU.id
   FOR NO KEY UPDATE;

  FOR v_cuenta IN
    SELECT DISTINCT
      CC.id
      FROM cuentas AS CC
     WHERE CC.id = ANY(p_cuentas)
     ORDER BY CC.id
  LOOP
    UPDATE cuentas AS CU
       SET saldo = CU.saldo_inicial + COALESCE((
             SELECT
               SUM(MS.importe_firmado)
               FROM vw_movimientos_saldo AS MS
              WHERE MS.cuenta_id = CU.id
                AND MS.estado = 1
                AND MS.deleted_at IS NULL
                AND MS.moneda = CU.moneda
           ), 0),
           updated_at = NOW()
     WHERE CU.id = v_cuenta;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6.5 Presupuestos: la cuota del período ya cuenta como gasto (AC-15.3)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_presupuestos_progreso AS
WITH gastos AS (
  SELECT
    PR.id AS presupuesto_id,
    COALESCE(SUM(MO.importe) FILTER (WHERE MO.estado = 1 OR CG.movimiento_id IS NOT NULL), 0)::NUMERIC(18,2) AS pagado,
    COALESCE(SUM(MO.importe) FILTER (WHERE MO.estado = 0 AND CG.movimiento_id IS NULL), 0)::NUMERIC(18,2) AS pendiente
  FROM presupuestos AS PR
  LEFT JOIN movimientos AS MO ON MO.usuario_id = PR.usuario_id
    AND MO.fecha BETWEEN PR.periodo_inicio AND PR.periodo_fin
    AND MO.tipo = 'Egreso'
    AND MO.deleted_at IS NULL
    AND MO.transferencia_tipo IS DISTINCT FROM 'interna'
    AND (
      PR.categoria_id IS NULL
      OR MO.categoria_id = PR.categoria_id
    )
    AND (
      MO.transferencia_tipo IS DISTINCT FROM 'externa'
      OR EXISTS (
        SELECT
          1
        FROM presupuestos AS PX
        WHERE PX.usuario_id = MO.usuario_id
          AND PX.categoria_id = MO.categoria_id
          AND PX.deleted_at IS NULL
          AND MO.fecha BETWEEN PX.periodo_inicio AND PX.periodo_fin
      )
    )
  LEFT JOIN LATERAL (
    SELECT
      CT.movimiento_id
    FROM vw_cargos_tarjeta AS CT
    WHERE CT.movimiento_id = MO.id
    LIMIT 1
  ) AS CG ON TRUE
  WHERE PR.deleted_at IS NULL
  GROUP BY PR.id
)
SELECT
  PR.id,
  PR.usuario_id,
  PR.mes,
  PR.categoria_id,
  PR.importe_limite,
  PR.umbral_aviso,
  COALESCE(GA.pagado, 0)::NUMERIC(18,2) AS importe_gastado,
  COALESCE(GA.pendiente, 0)::NUMERIC(18,2) AS importe_pendiente,
  (PR.importe_limite - COALESCE(GA.pagado, 0))::NUMERIC(18,2) AS importe_restante,
  ROUND(COALESCE(GA.pagado, 0) * 100 / PR.importe_limite, 2) AS porcentaje_usado,
  CASE
    WHEN COALESCE(GA.pagado, 0) > PR.importe_limite THEN 'excedido'
    WHEN COALESCE(GA.pagado, 0) * 100 >= PR.importe_limite * PR.umbral_aviso THEN 'cerca_del_limite'
    ELSE 'normal'
  END AS estado,
  PR.periodo_inicio,
  PR.periodo_fin
FROM presupuestos AS PR
LEFT JOIN gastos AS GA ON GA.presupuesto_id = PR.id
WHERE PR.deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 7. Permisos de runtime
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tarjetas_calendario,
  compras_tarjeta,
  cuotas_tarjeta,
  suscripciones_tarjeta,
  cargos_suscripcion_tarjeta,
  resumenes_tarjeta,
  pagos_tarjeta,
  conciliaciones_tarjeta,
  diferencias_conciliacion_tarjeta
  TO cierremes_app;

GRANT SELECT ON vw_cuotas_por_terminar, vw_cargos_tarjeta, vw_deuda_tarjeta TO cierremes_app;

GRANT EXECUTE ON FUNCTION fn_importe_cuota_tarjeta(numeric, smallint, smallint) TO cierremes_app;
GRANT EXECUTE ON FUNCTION fn_periodo_resumen_tarjeta(uuid, date) TO cierremes_app;
GRANT EXECUTE ON FUNCTION fn_vencimiento_tarjeta(uuid, date) TO cierremes_app;

COMMIT;
