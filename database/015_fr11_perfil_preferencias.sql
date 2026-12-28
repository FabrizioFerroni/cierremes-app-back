-- ============================================================================
-- CierreMes / cierremes-app-back — FR-11 Perfil y preferencias
-- Migración prevista: 015 (siguiente a 014_fr10_multimoneda.sql).
-- Issue #35. Requisito: requisitos-finanzas.md, FR-11 (AC-11.1 a AC-11.6).
-- Aditiva e idempotente. Sobre 001..014; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Modelo:
--   1. usuarios: agrega zona_horaria (nombre IANA), formato_fecha y
--      dia_inicio_mes (1..28). nombre, apellido, pais y moneda_base ya
--      existen (001 y 014). Los datos de perfil son privados: no se crean
--      vistas ni funciones públicas que expongan filas de otros usuarios;
--      el acceso queda en el endpoint autenticado por usuario_id.
--   2. Períodos mensuales variables: inicio_periodo_mes(fecha, día) y
--      fin_periodo_mes(fecha, día). La fecha del movimiento no se toca;
--      solo cambia el período al que pertenece. vw_movimientos_periodo
--      expone cada movimiento con su período actual.
--   3. presupuestos (FR-07): agrega periodo_inicio y periodo_fin, backfill
--      desde mes (día 1), mantiene mes como mes ancla por compatibilidad y
--      pasa la unicidad a (usuario, periodo_inicio, categoría/global).
--      Los presupuestos existentes conservan su período al cambiar el inicio
--      de mes; los nuevos usan el día configurado. La vista de progreso suma
--      movimientos por el rango guardado del presupuesto (sin mover fechas).
--   4. copiar_presupuestos_mes mantiene la firma (usuario, mes día 1),
--      calcula el período destino con el día configurado y copia del mes
--      anterior sin pisar existentes.
--
-- Errores:
--   23514 por CHECK (dia_inicio_mes 1..28, formato_fecha permitido, período
--         coherente, moneda_base, etc.).
--   23505 por presupuesto duplicado en el mismo período.
--   22023 por parámetro de período inválido (día fuera de 1..28 o mes que no
--         es día 1 en copiar_presupuestos_mes).
--   CM022 -> zona_horaria no es un nombre IANA válido.
--
-- Fuera de esta migración:
--   - Endpoints, DTOs y UI de perfil, sugerencia de moneda por país/IP.
--   - Onboarding de primera cuenta (FR-12) y eliminación de cuenta/cambio de
--     contraseña (issues #35/#31).
--   - Adaptación de la vista mensual, tablero y reportes para consumir las
--     funciones/vista de período (FR-04/FR-08/FR-09).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Preferencias de perfil en usuarios
--    nombre, apellido, pais y moneda_base ya existen; solo se agregan las
--    columnas que faltaban para FR-11.
-- ---------------------------------------------------------------------------
ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS zona_horaria text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires';

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS formato_fecha text NOT NULL DEFAULT 'DD/MM/YYYY';

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS dia_inicio_mes smallint NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_usuarios_dia_inicio_mes'
      AND conrelid = 'usuarios'::REGCLASS
  ) THEN
    ALTER TABLE usuarios
      ADD CONSTRAINT ck_usuarios_dia_inicio_mes
      CHECK (dia_inicio_mes BETWEEN 1 AND 28);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_usuarios_formato_fecha'
      AND conrelid = 'usuarios'::REGCLASS
  ) THEN
    ALTER TABLE usuarios
      ADD CONSTRAINT ck_usuarios_formato_fecha
      CHECK (formato_fecha IN ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION trg_usuarios_zona_horaria_valida()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_timezone_names AS TZ
    WHERE TZ.name = NEW.zona_horaria
  ) THEN
    RAISE EXCEPTION
      'La zona horaria debe ser un nombre IANA válido'
      USING ERRCODE = 'CM022';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuarios_zona_horaria ON usuarios;
CREATE TRIGGER trg_usuarios_zona_horaria
BEFORE INSERT OR UPDATE OF zona_horaria ON usuarios
FOR EACH ROW EXECUTE FUNCTION trg_usuarios_zona_horaria_valida();

-- ---------------------------------------------------------------------------
-- 2. Cálculo de períodos mensuales con día de inicio 1..28
--    El período contiene a la fecha si su día es >= día de inicio; si no,
--    pertenece al período que empezó el mes anterior. La fecha del
--    movimiento nunca se modifica.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inicio_periodo_mes(p_fecha date, p_dia_inicio smallint)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_fecha IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_dia_inicio IS NULL OR p_dia_inicio < 1 OR p_dia_inicio > 28 THEN
    RAISE EXCEPTION
      'El día de inicio de mes debe estar entre 1 y 28'
      USING ERRCODE = '22023';
  END IF;

  IF EXTRACT(DAY FROM p_fecha)::INTEGER >= p_dia_inicio THEN
    RETURN date_trunc('month', p_fecha)::DATE + (p_dia_inicio - 1)::INTEGER;
  END IF;

  RETURN (date_trunc('month', p_fecha) - INTERVAL '1 month')::DATE + (p_dia_inicio - 1)::INTEGER;
END;
$$;

CREATE OR REPLACE FUNCTION fin_periodo_mes(p_fecha date, p_dia_inicio smallint)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_fecha IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN (inicio_periodo_mes(p_fecha, p_dia_inicio) + INTERVAL '1 month' - INTERVAL '1 day')::DATE;
END;
$$;

-- Vista de apoyo para vista mensual, tablero y reportes: cada movimiento con
-- el período que le corresponde según el día de inicio actual del usuario.
-- No cambia movimientos.fecha ni guarda el período en la tabla de movimientos.
CREATE OR REPLACE VIEW vw_movimientos_periodo AS
SELECT
  MO.id,
  MO.usuario_id,
  MO.fecha,
  MO.deleted_at,
  US.dia_inicio_mes,
  date_trunc('month', inicio_periodo_mes(MO.fecha, US.dia_inicio_mes))::DATE AS mes,
  inicio_periodo_mes(MO.fecha, US.dia_inicio_mes) AS periodo_inicio,
  fin_periodo_mes(MO.fecha, US.dia_inicio_mes) AS periodo_fin
FROM movimientos AS MO
INNER JOIN usuarios AS US ON US.id = MO.usuario_id;

-- ---------------------------------------------------------------------------
-- 3. Presupuestos con período real
--    - período_inicio/periodo_fin guardan el rango real del presupuesto;
--      periodo_fin = periodo_inicio + 1 mes - 1 día.
--    - Los existentes (todos con día 1) se backfillean sin mover fechas.
--    - mes se conserva como mes ancla (día 1) por compatibilidad con FR-07.
--    - Si el usuario cambia dia_inicio_mes, los presupuestos ya creados
--      mantienen su período guardado; los nuevos usan el día vigente.
-- ---------------------------------------------------------------------------
ALTER TABLE presupuestos
  ADD COLUMN IF NOT EXISTS periodo_inicio date;

ALTER TABLE presupuestos
  ADD COLUMN IF NOT EXISTS periodo_fin date;

UPDATE presupuestos AS PR
SET periodo_inicio = PR.mes,
    periodo_fin = (PR.mes + INTERVAL '1 month' - INTERVAL '1 day')::DATE
WHERE PR.periodo_inicio IS NULL
   OR PR.periodo_fin IS NULL;

ALTER TABLE presupuestos
  ALTER COLUMN periodo_inicio SET NOT NULL;

ALTER TABLE presupuestos
  ALTER COLUMN periodo_fin SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_presupuestos_periodo_fin'
      AND conrelid = 'presupuestos'::REGCLASS
  ) THEN
    ALTER TABLE presupuestos
      ADD CONSTRAINT ck_presupuestos_periodo_fin
      CHECK (periodo_fin = (periodo_inicio + INTERVAL '1 month' - INTERVAL '1 day')::DATE);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_presupuestos_mes_coherente'
      AND conrelid = 'presupuestos'::REGCLASS
  ) THEN
    ALTER TABLE presupuestos
      ADD CONSTRAINT ck_presupuestos_mes_coherente
      CHECK (mes = date_trunc('month', periodo_inicio)::DATE);
  END IF;
END $$;

-- La unicidad pasa del mes calendario al período real. Se eliminan los
-- índices únicos viejos para poder crear un presupuesto nuevo del mismo mes
-- ancla con el período vigente después de cambiar dia_inicio_mes.
DROP INDEX IF EXISTS uq_presupuestos_categoria_mes;
DROP INDEX IF EXISTS uq_presupuestos_global_mes;

CREATE UNIQUE INDEX IF NOT EXISTS uq_presupuestos_categoria_periodo
  ON presupuestos (usuario_id, periodo_inicio, categoria_id)
  WHERE categoria_id IS NOT NULL
    AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_presupuestos_global_periodo
  ON presupuestos (usuario_id, periodo_inicio)
  WHERE categoria_id IS NULL
    AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS ix_presupuestos_usuario_periodo
  ON presupuestos (usuario_id, periodo_inicio, periodo_fin)
  WHERE deleted_at IS NULL;

-- Rango por usuario para sumar consumos dentro del período de cada presupuesto.
CREATE INDEX IF NOT EXISTS ix_movimientos_usuario_fecha
  ON movimientos (usuario_id, fecha)
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION trg_presupuestos_periodo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_dia_inicio smallint;
BEGIN
  SELECT US.dia_inicio_mes
  INTO v_dia_inicio
  FROM usuarios AS US
  WHERE US.id = NEW.usuario_id;

  -- Si el usuario no existe, la FK lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.periodo_inicio IS NULL
     AND (
       TG_OP = 'INSERT'
       OR NEW.mes IS DISTINCT FROM OLD.mes
       OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
     ) THEN
    IF NEW.mes IS NULL THEN
      RAISE EXCEPTION
        'El presupuesto necesita mes o periodo_inicio'
        USING ERRCODE = '23502';
    END IF;
    NEW.periodo_inicio := NEW.mes + (v_dia_inicio - 1)::INTEGER;
    NEW.periodo_fin := (NEW.periodo_inicio + INTERVAL '1 month' - INTERVAL '1 day')::DATE;
  ELSIF NEW.periodo_fin IS NULL THEN
    IF NEW.periodo_inicio IS NULL THEN
      RAISE EXCEPTION
        'El presupuesto necesita un período completo'
        USING ERRCODE = '23514';
    END IF;
    NEW.periodo_fin := (NEW.periodo_inicio + INTERVAL '1 month' - INTERVAL '1 day')::DATE;
  END IF;

  IF NEW.mes IS NULL THEN
    NEW.mes := date_trunc('month', NEW.periodo_inicio)::DATE;
  END IF;

  IF NEW.mes IS DISTINCT FROM date_trunc('month', NEW.periodo_inicio)::DATE THEN
    RAISE EXCEPTION
      'El mes del presupuesto debe coincidir con el inicio de su período'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.periodo_fin IS DISTINCT FROM (NEW.periodo_inicio + INTERVAL '1 month' - INTERVAL '1 day')::DATE THEN
    RAISE EXCEPTION
      'El fin del presupuesto debe ser el día anterior al mismo día del mes siguiente'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' OR NEW.periodo_inicio IS DISTINCT FROM OLD.periodo_inicio THEN
    IF EXTRACT(DAY FROM NEW.periodo_inicio)::INTEGER <> v_dia_inicio THEN
      RAISE EXCEPTION
        'El día de inicio del período debe coincidir con el día configurado en el perfil'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_presupuestos_periodo ON presupuestos;
CREATE TRIGGER trg_presupuestos_periodo
BEFORE INSERT OR UPDATE OF mes, usuario_id, periodo_inicio, periodo_fin ON presupuestos
FOR EACH ROW EXECUTE FUNCTION trg_presupuestos_periodo();

-- ---------------------------------------------------------------------------
-- 4. Progreso de presupuestos por el rango real de cada presupuesto
--    Se conserva el contrato de vw_presupuestos_progreso (incluido mes) y se
--    agregan periodo_inicio/periodo_fin. Solo suma egresos Pagados (estado=1);
--    los Pendientes van a importe_pendiente. Se excluyen transferencias
--    internas, movimientos borrados y transferencias externas cuya categoría
--    no tenga un presupuesto activo que cubra la fecha del movimiento.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_presupuestos_progreso AS
WITH gastos AS (
  SELECT
    PR.id AS presupuesto_id,
    COALESCE(SUM(MO.importe) FILTER (WHERE MO.estado = 1), 0)::NUMERIC(18,2) AS pagado,
    COALESCE(SUM(MO.importe) FILTER (WHERE MO.estado = 0), 0)::NUMERIC(18,2) AS pendiente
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
        SELECT 1
        FROM presupuestos AS PX
        WHERE PX.usuario_id = MO.usuario_id
          AND PX.categoria_id = MO.categoria_id
          AND PX.deleted_at IS NULL
          AND MO.fecha BETWEEN PX.periodo_inicio AND PX.periodo_fin
      )
    )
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
-- 5. Copiar presupuestos del mes anterior respetando el día de inicio
--    La firma no cambia: p_mes sigue siendo el día 1 del mes ancla destino.
--    El período destino se calcula con el dia_inicio_mes actual del usuario.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION copiar_presupuestos_mes(p_usuario_id uuid, p_mes date)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_dia_inicio smallint;
  v_inicio date;
  v_insertados integer;
BEGIN
  IF p_mes IS NULL OR EXTRACT(DAY FROM p_mes) <> 1 THEN
    RAISE EXCEPTION
      'El mes debe ser el primer día del mes calendario'
      USING ERRCODE = '22023';
  END IF;

  SELECT US.dia_inicio_mes
  INTO v_dia_inicio
  FROM usuarios AS US
  WHERE US.id = p_usuario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'El usuario no existe'
      USING ERRCODE = '23503';
  END IF;

  v_inicio := p_mes + (v_dia_inicio - 1)::INTEGER;

  INSERT INTO presupuestos (
    usuario_id,
    categoria_id,
    tipo,
    mes,
    periodo_inicio,
    periodo_fin,
    importe_limite,
    umbral_aviso
  )
  SELECT
    PR.usuario_id,
    PR.categoria_id,
    PR.tipo,
    p_mes,
    v_inicio,
    (v_inicio + INTERVAL '1 month' - INTERVAL '1 day')::DATE,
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

-- ---------------------------------------------------------------------------
-- 6. Permisos de runtime para los objetos nuevos
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION inicio_periodo_mes(date, smallint) TO cierremes_app;
GRANT EXECUTE ON FUNCTION fin_periodo_mes(date, smallint) TO cierremes_app;
GRANT SELECT ON vw_movimientos_periodo TO cierremes_app;

COMMIT;
