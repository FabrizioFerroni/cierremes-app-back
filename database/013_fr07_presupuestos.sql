-- ============================================================================
-- CierreMes / cierremes-app-back — FR-07 Presupuestos
-- Migración prevista: 013 (siguiente a 012_fr06_vista_vigentes.sql).
-- Issue #42. Requisito: requisitos-finanzas.md, FR-07 (AC-07.1 a AC-07.5).
-- Aditiva e idempotente. Sobre 001..012; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   1. presupuestos: límite mensual por usuario y categoría de Egreso.
--      categoria_id NULL = presupuesto global del mes.
--      mes = día 1 del mes calendario (FR-11 aún no define otro calendario).
--      tipo queda fijo en 'Egreso' para la FK compuesta a categorias.
--      deleted_at = borrado lógico.
--   2. Unicidad con índices parciales:
--        - un presupuesto activo por usuario, mes y categoría;
--        - un presupuesto global activo por usuario y mes.
--      Los NULL no chocan en un UNIQUE común, por eso se usan dos índices.
--   3. Trigger de categoría en presupuestos:
--        - la categoría de sistema 'transferencia_interna' (Transferencia)
--          no admite presupuesto -> CM018.
--        - una categoría archivada o eliminada no admite presupuesto nuevo
--          (alta o cambio de categoría) -> CM019. Un presupuesto ya creado
--          sigue visible y editable aunque la categoría se archive después.
--   4. Vista vw_presupuestos_progreso: consumo, restante, porcentaje, estado
--      y pendientes por presupuesto. Solo suma egresos Pagados (estado = 1);
--      los Pendientes (estado = 0) van en importe_pendiente y no consumen.
--      Excluye transferencias internas (transferencia_tipo = 'interna'),
--      movimientos borrados y transferencias externas cuya categoría no
--      tenga presupuesto activo en ese mes. Excedido solo si el gasto supera
--      el 100% del límite.
--   5. Función copiar_presupuestos_mes(usuario, mes): copia los presupuestos
--      activos del mes anterior al mes indicado, con su mismo umbral (o el
--      80 por defecto si no tuviera), sin duplicar ni pisar los existentes.
--      Omite categorías archivadas, eliminadas o de sistema interna.
--      Devuelve la cantidad insertada.
--
-- Errores:
--   23514 por CHECK (mes, importe, umbral, tipo).
--   23505 por unicidad de presupuesto activo (categoría o global).
--   23503 por FK (categoría inexistente, de otro usuario o de tipo no Egreso).
--   CM018 -> categoría de sistema Transferencia (interna) en presupuesto (400).
--   CM019 -> categoría archivada/eliminada en presupuesto nuevo (409).
--   22023 si copiar_presupuestos_mes recibe un mes que no es día 1.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Presupuestos mensuales por categoría o globales
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS presupuestos (
  id              uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id      uuid           NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  categoria_id    uuid,
  tipo            varchar(10)    NOT NULL DEFAULT 'Egreso',
  mes             date           NOT NULL,
  importe_limite  numeric(18,2)  NOT NULL,
  umbral_aviso    numeric(5,2)   NOT NULL DEFAULT 80.00,
  created_at      timestamptz    NOT NULL DEFAULT now(),
  updated_at      timestamptz    NOT NULL DEFAULT now(),
  deleted_at      timestamptz,

  CONSTRAINT ck_presupuestos_tipo CHECK (tipo = 'Egreso'),
  CONSTRAINT ck_presupuestos_mes CHECK (EXTRACT(DAY FROM mes) = 1),
  CONSTRAINT ck_presupuestos_importe CHECK (importe_limite > 0),
  CONSTRAINT ck_presupuestos_umbral CHECK (umbral_aviso BETWEEN 1 AND 100),
  CONSTRAINT fk_presupuestos_categoria FOREIGN KEY (categoria_id, tipo, usuario_id) REFERENCES categorias (id, tipo, usuario_id) ON DELETE RESTRICT
);

-- Un presupuesto activo por categoría y mes (categoría no nula).
CREATE UNIQUE INDEX IF NOT EXISTS uq_presupuestos_categoria_mes ON presupuestos (usuario_id, mes, categoria_id) WHERE categoria_id IS NOT NULL AND deleted_at IS NULL;

-- Un solo presupuesto global activo por mes (categoría nula).
CREATE UNIQUE INDEX IF NOT EXISTS uq_presupuestos_global_mes ON presupuestos (usuario_id, mes) WHERE categoria_id IS NULL AND deleted_at IS NULL;

-- Listado por mes y lectura del mes anterior para copiar.
CREATE INDEX IF NOT EXISTS ix_presupuestos_usuario_mes ON presupuestos (usuario_id, mes) WHERE deleted_at IS NULL;

-- Necesario para la FK compuesta al actualizar o borrar categorías.
CREATE INDEX IF NOT EXISTS ix_presupuestos_categoria ON presupuestos (categoria_id);

-- ---------------------------------------------------------------------------
-- 2. Validación de categoría para presupuestos
--    - Categoría NULL (global): permitida.
--    - Categoría de sistema 'transferencia_interna' (Transferencia): CM018.
--    - Categoría archivada o eliminada: CM019 solo en alta o si cambia la
--      categoría (dueño o tipo); editar límite/umbral de un presupuesto ya
--      creado sigue permitido aunque la categoría se haya archivado después.
--    - Si la categoría no existe o es de otro usuario/tipo, no se levanta un
--      código propio: la FK fk_presupuestos_categoria devuelve 23503.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_presupuestos_categoria_valida()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_clave_sistema varchar(40);
  v_archivada_en  timestamptz;
  v_deleted_at    timestamptz;
  v_validar_estado boolean;
BEGIN
  IF NEW.categoria_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    CA.clave_sistema,
    CA.archivada_en,
    CA.deleted_at
  INTO
    v_clave_sistema,
    v_archivada_en,
    v_deleted_at
  FROM categorias AS CA
  WHERE CA.id = NEW.categoria_id
    AND CA.usuario_id = NEW.usuario_id
    AND CA.tipo = NEW.tipo;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_clave_sistema = 'transferencia_interna' THEN
    RAISE EXCEPTION
      'La categoría de sistema Transferencia no admite presupuesto'
      USING ERRCODE = 'CM018';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_validar_estado := TRUE;
  ELSE
    v_validar_estado := NEW.categoria_id IS DISTINCT FROM OLD.categoria_id
      OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
      OR NEW.tipo IS DISTINCT FROM OLD.tipo;
  END IF;

  IF v_validar_estado AND (v_archivada_en IS NOT NULL OR v_deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION
      'La categoría está archivada o eliminada y no admite un presupuesto nuevo'
      USING ERRCODE = 'CM019';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_presupuestos_categoria_valida ON presupuestos;
CREATE TRIGGER trg_presupuestos_categoria_valida
BEFORE INSERT OR UPDATE OF categoria_id, usuario_id, tipo ON presupuestos
FOR EACH ROW EXECUTE FUNCTION trg_presupuestos_categoria_valida();

-- ---------------------------------------------------------------------------
-- 3. Vista de progreso: consumo solo con egresos pagados
--    - importe_gastado: egresos con estado = 1 (Pagado) del mes.
--    - importe_pendiente: egresos con estado = 0 (Pendiente), informativo.
--    - importe_restante: límite - gastado (negativo si excedido).
--    - porcentaje_usado: gastado * 100 / límite, redondeado a 2 decimales.
--    - estado: 'normal' | 'cerca_del_limite' | 'excedido'.
--    - excedido solo si gastado > límite (progreso > 100%); exactamente 100%
--      queda cerca_del_limite con restante 0.
--    Los presupuestos globales (categoria_id NULL) suman todas las categorías
--    de Egreso del mes; los de categoría suman solo esa categoría.
--    Las transferencias externas cuentan solo si su categoría tiene un
--    presupuesto activo del mismo usuario y mes (sea cual sea el presupuesto
--    que se esté mirando); si su categoría no está presupuestada, no suman
--    ni en el presupuesto de categoría ni en el global.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_presupuestos_progreso AS
WITH gastos AS (
  SELECT
    MO.usuario_id,
    date_trunc('month', MO.fecha)::DATE AS mes,
    MO.categoria_id,
    SUM(MO.importe) FILTER (WHERE MO.estado = 1) AS pagado,
    SUM(MO.importe) FILTER (WHERE MO.estado = 0) AS pendiente
  FROM movimientos AS MO
  WHERE MO.tipo = 'Egreso'
    AND MO.deleted_at IS NULL
    AND MO.transferencia_tipo IS DISTINCT FROM 'interna'
    AND (
      MO.transferencia_tipo IS DISTINCT FROM 'externa'
      OR EXISTS (
        SELECT
          1
        FROM presupuestos AS PX
        WHERE PX.usuario_id = MO.usuario_id
          AND PX.mes = date_trunc('month', MO.fecha)::DATE
          AND PX.categoria_id = MO.categoria_id
          AND PX.deleted_at IS NULL
      )
    )
  GROUP BY MO.usuario_id, date_trunc('month', MO.fecha)::DATE, MO.categoria_id
),
gastos_mes AS (
  SELECT
    GA.usuario_id,
    GA.mes,
    SUM(GA.pagado) AS pagado,
    SUM(GA.pendiente) AS pendiente
  FROM gastos AS GA
  GROUP BY GA.usuario_id, GA.mes
),
calculo AS (
  SELECT
    PR.id,
    PR.usuario_id,
    PR.mes,
    PR.categoria_id,
    PR.importe_limite,
    PR.umbral_aviso,
    COALESCE(
      CASE
        WHEN PR.categoria_id IS NULL THEN GM.pagado
        ELSE GC.pagado
      END,
      0
    )::NUMERIC(18,2) AS importe_gastado,
    COALESCE(
      CASE
        WHEN PR.categoria_id IS NULL THEN GM.pendiente
        ELSE GC.pendiente
      END,
      0
    )::NUMERIC(18,2) AS importe_pendiente
  FROM presupuestos AS PR
  LEFT JOIN gastos AS GC ON GC.usuario_id = PR.usuario_id AND GC.mes = PR.mes AND GC.categoria_id = PR.categoria_id
  LEFT JOIN gastos_mes AS GM ON GM.usuario_id = PR.usuario_id AND GM.mes = PR.mes
  WHERE PR.deleted_at IS NULL
)
SELECT
  CA.id,
  CA.usuario_id,
  CA.mes,
  CA.categoria_id,
  CA.importe_limite,
  CA.umbral_aviso,
  CA.importe_gastado,
  CA.importe_pendiente,
  (CA.importe_limite - CA.importe_gastado)::NUMERIC(18,2) AS importe_restante,
  ROUND(CA.importe_gastado * 100 / CA.importe_limite, 2) AS porcentaje_usado,
  CASE
    WHEN CA.importe_gastado > CA.importe_limite THEN 'excedido'
    WHEN CA.importe_gastado * 100 >= CA.importe_limite * CA.umbral_aviso THEN 'cerca_del_limite'
    ELSE 'normal'
  END AS estado
FROM calculo AS CA;

-- ---------------------------------------------------------------------------
-- 4. Copiar los presupuestos activos del mes anterior
--    Mismo límite, umbral y categoría; mes destino nuevo e id nuevo.
--    Omite categorías archivadas, eliminadas o de sistema interna, porque
--    no admiten un presupuesto nuevo. Los globales siempre se copian.
--    ON CONFLICT DO NOTHING respeta los presupuestos que ya existan en el
--    mes destino (no los pisa) y hace la operación repetible (2da copia = 0).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION copiar_presupuestos_mes(p_usuario_id uuid, p_mes date)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_insertados integer;
BEGIN
  IF p_mes IS NULL OR EXTRACT(DAY FROM p_mes) <> 1 THEN
    RAISE EXCEPTION
      'El mes debe ser el primer día del mes calendario'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO presupuestos (
    usuario_id,
    categoria_id,
    tipo,
    mes,
    importe_limite,
    umbral_aviso
  )
  SELECT
    PR.usuario_id,
    PR.categoria_id,
    PR.tipo,
    p_mes,
    PR.importe_limite,
    PR.umbral_aviso
  FROM presupuestos AS PR
  LEFT JOIN categorias AS CA ON CA.id = PR.categoria_id AND CA.usuario_id = PR.usuario_id AND CA.tipo = PR.tipo
  WHERE PR.usuario_id = p_usuario_id
    AND PR.mes = (p_mes - INTERVAL '1 month')::DATE
    AND PR.deleted_at IS NULL
    AND (
      PR.categoria_id IS NULL
      OR (
        CA.archivada_en IS NULL
        AND CA.deleted_at IS NULL
        AND CA.clave_sistema IS DISTINCT FROM 'transferencia_interna'
      )
    )
  ON CONFLICT DO NOTHING;

  GET DIAGNOSTICS v_insertados = ROW_COUNT;
  RETURN v_insertados;
END;
$$;

COMMIT;
