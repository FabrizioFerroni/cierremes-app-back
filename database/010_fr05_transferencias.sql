-- ============================================================================
-- CierreMes / cierremes-app-back — 010_fr05_transferencias.sql
-- Issue #54 — FR-05 Transferencias internas y externas.
-- Sobre 001, 004, 005, 006, 007, 008 y 009.
-- Aditiva e idempotente. PostgreSQL 14+/15+. No editar 004..009.
--
-- Agrega:
--   1. movimientos.alias_cbu text NULL (alias/CBU de la contraparte externa;
--      opcional, sin cifrar, solo permitido en transferencia_tipo='externa').
--   2. movimientos.transferencia_id uuid NULL: mismo valor en las dos patas
--      de una transferencia interna. Un índice permite consultar/borrar ambas
--      patas por ese id. El uuid lo genera la API y es el id de la operación.
--   3. Coherencia del marcador:
--        - 'interna' exige transferencia_id y una categoría de sistema
--          'transferencia_interna' (Transferencia, Egreso o Ingreso).
--        - 'externa' y los movimientos comunes exigen transferencia_id NULL.
--        - alias_cbu solo se admite en 'externa' y, si está, no puede ser
--          solo espacios.
--   4. Integridad del grupo de transferencia interna (trigger diferido, se
--      valida al COMMIT): exactamente dos patas activas (no soft-deleted),
--      una Egreso y una Ingreso, cuentas distintas, mismo usuario, importe,
--      moneda, fecha y estado. Insertar, editar, borrar o restaurar una sola
--      pata falla el COMMIT con CM010/CM011: obliga a operar las dos juntas.
--      Un grupo con ambas patas borradas (lógicas o físicas) se permite.
--   5. Categorías de sistema por usuario (tabla categorias existente, que
--      sigue siendo por usuario; no se cambia usuario_id NOT NULL):
--        - categorias.clave_sistema varchar(40) NULL.
--          NULL = categoría común. Valores:
--            'transferencia_interna'  -> "Transferencia" (dos filas: Egreso
--                                        e Ingreso, una por tipo para cumplir
--                                        fk_mov_categoria).
--            'transferencia_terceros' -> "Transferencia a terceros" (Egreso).
--        - Índice único (usuario_id, tipo, clave_sistema) WHERE
--          clave_sistema IS NOT NULL AND deleted_at IS NULL.
--        - Función crear_categorias_sistema(uuid) idempotente.
--        - crear_categorias_por_defecto(uuid) ahora crea 10 + 3 = 13 y
--          devuelve 13 (antes 10). Los usuarios existentes se backfillean acá.
--        - Triggers protegen las categorías de sistema: no se eliminan,
--          archivan, renombran, cambian de tipo/usuario/clave ni reciben padre.
--          color e icono sí se pueden editar.
--        - El sistema "Transferencia" (clave transferencia_interna) solo se
--          usa en patas internas. "Transferencia a terceros" es la categoría
--          por defecto de la externa, pero la API puede guardar la externa
--          con cualquier otra categoría de Egreso (FR-05).
--
-- Errores:
--   23514 por CHECK (ver nombres abajo).
--   CM010 -> una transferencia interna no tiene exactamente dos patas activas.
--   CM011 -> las dos patas no son coherentes (misma cuenta, distinto importe,
--            moneda, fecha, estado, usuario o tipos no opuestos).
--   CM012 -> categoría incorrecta para transferencia interna (o se intenta
--            usar la categoría interna en algo que no es transferencia interna).
--   CM013 -> se intentó borrar/archivar/renombrar/cambiar una categoría de
--            sistema, o convertir una categoría común en sistema.
--   En HTTP: CHECK, CM011 y CM012 -> 400; CM010 y CM013 -> 409 (conflicto de
--   estado). El filtro de la API decide; los códigos son estables.
--
-- Neto y reportes (lo calcula la API, no la base):
--   neto = SUM(CASE tipo WHEN 'Ingreso' THEN importe ELSE -importe END)
--          WHERE estado = 1 AND deleted_at IS NULL
--            AND transferencia_tipo IS DISTINCT FROM 'interna'
--   Para presupuestos/reportes por categoría, excluir las categorías con
--   clave_sistema = 'transferencia_interna' (y/o transferencia_tipo='interna').
--   "Transferencia a terceros" cuenta como egreso común.
--
-- Riesgo con datos existentes:
--   - Filas actuales de movimientos quedan con alias_cbu y transferencia_id
--     NULL; no se toca ningún movimiento existente.
--   - A cada usuario no borrado se le agregan 3 categorías de sistema. Si ya
--     tenía una categoría común llamada "Transferencia" o "Transferencia a
--     terceros", no se pisa: la de sistema se crea como "Transferencia
--     (sistema)" (o "Transferencia a terceros (sistema)") y la API la ubica
--     igual por clave_sistema. Caso extremo: si también existe ese nombre,
--     prueba con " (sistema 2)", etc.; si no puede, falla con CM013.
--   - Usuarios con deleted_at NOT NULL no reciben categorías; si se restauran,
--     alcanza con llamar a crear_categorias_sistema(uuid) o re-correr 010.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1-2. Columnas nuevas
-- ---------------------------------------------------------------------------
ALTER TABLE categorias
  ADD COLUMN IF NOT EXISTS clave_sistema varchar(40);

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS alias_cbu text;

ALTER TABLE movimientos
  ADD COLUMN IF NOT EXISTS transferencia_id uuid;

-- ---------------------------------------------------------------------------
-- Constraints de columnas nuevas
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_categorias_clave_sistema'
       AND conrelid = 'categorias'::regclass
  ) THEN
    ALTER TABLE categorias
      ADD CONSTRAINT ck_categorias_clave_sistema
      CHECK (clave_sistema IS NULL
             OR clave_sistema IN ('transferencia_interna', 'transferencia_terceros'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_alias_cbu'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_alias_cbu
      CHECK (alias_cbu IS NULL OR btrim(alias_cbu) <> '');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_alias_cbu_externa'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_alias_cbu_externa
      CHECK (alias_cbu IS NULL OR transferencia_tipo IS NOT DISTINCT FROM 'externa');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_transferencia_interna_id'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_transferencia_interna_id
      CHECK (transferencia_tipo IS DISTINCT FROM 'interna'
             OR transferencia_id IS NOT NULL);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_transferencia_id_solo_interna'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_transferencia_id_solo_interna
      CHECK (transferencia_tipo IS NOT DISTINCT FROM 'interna' OR transferencia_id IS NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Índices
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_categorias_clave_sistema
  ON categorias (usuario_id, tipo, clave_sistema)
  WHERE clave_sistema IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS ix_mov_transferencia_id
  ON movimientos (transferencia_id)
  WHERE transferencia_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Categorías de sistema
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION crear_categorias_sistema(p_usuario_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  r          record;
  v_nombre   text;
  v_filas    integer;
  v_total    integer := 0;
  v_intento  integer;
  v_creada   boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p_usuario_id) THEN
    RAISE EXCEPTION 'El usuario no existe'
      USING ERRCODE = '23503';
  END IF;

  FOR r IN
    SELECT * FROM (VALUES
      ('Transferencia',           'Egreso',  '#64748b', 'pi-arrows-h', 'transferencia_interna',  1),
      ('Transferencia',           'Ingreso', '#64748b', 'pi-arrows-h', 'transferencia_interna',  2),
      ('Transferencia a terceros','Egreso',  '#f97316', 'pi-send',     'transferencia_terceros', 3)
    ) AS d (nombre, tipo, color, icono, clave_sistema, orden)
    ORDER BY orden
  LOOP
    -- Ya existe (idempotencia normal): no insertar ni contar.
    IF EXISTS (
      SELECT 1 FROM categorias c
       WHERE c.usuario_id = p_usuario_id
         AND c.tipo = r.tipo
         AND c.clave_sistema = r.clave_sistema
         AND c.deleted_at IS NULL
    ) THEN
      CONTINUE;
    END IF;

    v_filas := 0;
    v_creada := false;

    -- Si el nombre está tomado por una categoría común del usuario, se usa
    -- un nombre alternativo. La API siempre ubica la categoría por clave.
    FOR v_intento IN 0..20 LOOP
      v_nombre := CASE
        WHEN v_intento = 0 THEN r.nombre
        WHEN v_intento = 1 THEN r.nombre || ' (sistema)'
        ELSE r.nombre || ' (sistema ' || v_intento || ')'
      END;

      INSERT INTO categorias (nombre, tipo, color, icono, usuario_id, clave_sistema)
      VALUES (v_nombre, r.tipo, r.color, r.icono, p_usuario_id, r.clave_sistema)
      ON CONFLICT DO NOTHING;

      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas > 0 THEN
        v_creada := true;
        v_total := v_total + v_filas;
        EXIT;
      END IF;

      -- Otra transacción pudo crearla mientras esperábamos el índice único.
      IF EXISTS (
        SELECT 1 FROM categorias c
         WHERE c.usuario_id = p_usuario_id
           AND c.tipo = r.tipo
           AND c.clave_sistema = r.clave_sistema
           AND c.deleted_at IS NULL
      ) THEN
        v_creada := true;
        EXIT;
      END IF;
    END LOOP;

    IF NOT v_creada THEN
      RAISE EXCEPTION
        'No se pudo crear la categoría de sistema "%" para el usuario % (todos los nombres alternativos están tomados)',
        r.nombre, p_usuario_id
        USING ERRCODE = 'CM013';
    END IF;
  END LOOP;

  RETURN v_total;
END;
$$;

GRANT EXECUTE ON FUNCTION crear_categorias_sistema(uuid) TO cierremes_app;

-- crear_categorias_por_defecto conserva las 10 de FR-02 y suma las 3 de
-- sistema. Misma firma y misma idempotencia (ON CONFLICT por nombre).
CREATE OR REPLACE FUNCTION crear_categorias_por_defecto(p_usuario_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_insertadas integer;
  v_sistema     integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = p_usuario_id) THEN
    RAISE EXCEPTION 'El usuario no existe'
      USING ERRCODE = '23503';
  END IF;

  INSERT INTO categorias (nombre, tipo, color, icono, usuario_id)
  SELECT d.nombre, d.tipo, d.color, d.icono, p_usuario_id
    FROM (VALUES
      ('Sueldo',         'Ingreso', '#22c55e', 'pi-wallet'),
      ('Otros ingresos', 'Ingreso', '#86efac', 'pi-plus-circle'),
      ('Alquiler',       'Egreso',  '#ef4444', 'pi-home'),
      ('Supermercado',   'Egreso',  '#f97316', 'pi-shopping-cart'),
      ('Transporte',     'Egreso',  '#0ea5e9', 'pi-car'),
      ('Servicios',      'Egreso',  '#8b5cf6', 'pi-bolt'),
      ('Ocio',           'Egreso',  '#ec4899', 'pi-star'),
      ('Salud',          'Egreso',  '#14b8a6', 'pi-heart'),
      ('Educación',      'Egreso',  '#6366f1', 'pi-book'),
      ('Otros gastos',   'Egreso',  '#64748b', 'pi-ellipsis-h')
    ) AS d(nombre, tipo, color, icono)
  ON CONFLICT (usuario_id, tipo, lower(nombre))
    WHERE deleted_at IS NULL
    DO NOTHING;

  GET DIAGNOSTICS v_insertadas = ROW_COUNT;

  v_sistema := crear_categorias_sistema(p_usuario_id);

  RETURN v_insertadas + v_sistema;
END;
$$;

GRANT EXECUTE ON FUNCTION crear_categorias_por_defecto(uuid) TO cierremes_app;

-- Backfill de usuarios existentes (no borrados). Idempotente: la segunda
-- corrida crea 0.
DO $$
DECLARE
  r          record;
  v_creadas  integer;
  v_total    integer := 0;
  v_usuarios integer := 0;
BEGIN
  FOR r IN
    SELECT u.id
      FROM usuarios u
     WHERE u.deleted_at IS NULL
     ORDER BY u.id
  LOOP
    v_creadas := crear_categorias_sistema(r.id);
    v_total := v_total + v_creadas;
    v_usuarios := v_usuarios + 1;
  END LOOP;

  RAISE NOTICE
    'Backfill FR-05: % usuarios revisados, % categorías de sistema creadas',
    v_usuarios, v_total;
END $$;

-- ---------------------------------------------------------------------------
-- Protección de categorías de sistema
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_categorias_sistema_protegida()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.clave_sistema IS NOT NULL THEN
      RAISE EXCEPTION 'Las categorías de sistema no se pueden eliminar'
        USING ERRCODE = 'CM013';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.clave_sistema IS NOT NULL THEN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      RAISE EXCEPTION 'Las categorías de sistema no se pueden eliminar'
        USING ERRCODE = 'CM013';
    END IF;

    IF NEW.archivada_en IS NOT NULL AND OLD.archivada_en IS NULL THEN
      RAISE EXCEPTION 'Las categorías de sistema no se pueden archivar'
        USING ERRCODE = 'CM013';
    END IF;

    IF NEW.clave_sistema IS DISTINCT FROM OLD.clave_sistema THEN
      RAISE EXCEPTION 'No se puede cambiar la clave de una categoría de sistema'
        USING ERRCODE = 'CM013';
    END IF;

    IF NEW.nombre IS DISTINCT FROM OLD.nombre THEN
      RAISE EXCEPTION 'Las categorías de sistema no se pueden renombrar'
        USING ERRCODE = 'CM013';
    END IF;

    IF NEW.tipo IS DISTINCT FROM OLD.tipo
       OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id THEN
      RAISE EXCEPTION 'No se puede cambiar el tipo ni el usuario de una categoría de sistema'
        USING ERRCODE = 'CM013';
    END IF;

    IF NEW.padre_id IS DISTINCT FROM OLD.padre_id THEN
      RAISE EXCEPTION 'Las categorías de sistema no pueden tener categoría padre ni ser hijas'
        USING ERRCODE = 'CM013';
    END IF;

    RETURN NEW;
  END IF;

  -- Una categoría común no se puede convertir en categoría de sistema.
  IF NEW.clave_sistema IS DISTINCT FROM OLD.clave_sistema THEN
    RAISE EXCEPTION 'No se puede convertir una categoría común en categoría de sistema'
      USING ERRCODE = 'CM013';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categorias_sistema_protegida ON categorias;
CREATE TRIGGER trg_categorias_sistema_protegida
BEFORE UPDATE OR DELETE ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_sistema_protegida();

-- ---------------------------------------------------------------------------
-- Categoría correcta para transferencia interna (CM012)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_categoria_transferencia()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_clave varchar(40);
BEGIN
  SELECT c.clave_sistema INTO v_clave
    FROM categorias c
   WHERE c.id = NEW.categoria_id;

  -- Si no existe, la FK fk_mov_categoria lanza 23503/CM009.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.transferencia_tipo = 'interna'
     AND v_clave IS DISTINCT FROM 'transferencia_interna' THEN
    RAISE EXCEPTION
      'La transferencia interna debe usar la categoría de sistema Transferencia'
      USING ERRCODE = 'CM012';
  END IF;

  IF NEW.transferencia_tipo IS DISTINCT FROM 'interna'
     AND v_clave = 'transferencia_interna' THEN
    RAISE EXCEPTION
      'La categoría de sistema Transferencia solo se usa en transferencias internas'
      USING ERRCODE = 'CM012';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_categoria_transferencia ON movimientos;
CREATE TRIGGER trg_movimientos_categoria_transferencia
BEFORE INSERT OR UPDATE OF categoria_id, transferencia_tipo ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_categoria_transferencia();

-- ---------------------------------------------------------------------------
-- Integridad de las dos patas de una transferencia interna.
-- Es un constraint trigger DIFERIDO: se evalúa en el COMMIT, así la API puede
-- insertar/editar/borrar las dos patas dentro de una misma transacción.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_transferencia_grupo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_ids        uuid[] := ARRAY[]::uuid[];
  v_id         uuid;
  v_activas    integer;
  v_usuarios   integer;
  v_cuentas    integer;
  v_tipos      integer;
  v_importes   integer;
  v_monedas    integer;
  v_fechas     integer;
  v_estados    integer;
  v_no_internas integer;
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

  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x ORDER BY x LOOP
    SELECT
      count(*) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.usuario_id) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.cuenta_id) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.tipo) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.importe) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT c.moneda) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.fecha) FILTER (WHERE m.deleted_at IS NULL),
      count(DISTINCT m.estado) FILTER (WHERE m.deleted_at IS NULL),
      count(*) FILTER (WHERE m.deleted_at IS NULL
                         AND m.transferencia_tipo IS DISTINCT FROM 'interna')
      INTO v_activas, v_usuarios, v_cuentas, v_tipos, v_importes,
           v_monedas, v_fechas, v_estados, v_no_internas
      FROM movimientos m
      JOIN cuentas c ON c.id = m.cuenta_id
     WHERE m.transferencia_id = v_id;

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

    IF v_importes <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna deben tener el mismo importe'
        USING ERRCODE = 'CM011';
    END IF;

    IF v_monedas <> 1 THEN
      RAISE EXCEPTION
        'Las dos patas de una transferencia interna deben ser de la misma moneda'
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
  END LOOP;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_transferencia_grupo ON movimientos;
CREATE CONSTRAINT TRIGGER trg_movimientos_transferencia_grupo
AFTER INSERT OR UPDATE OR DELETE ON movimientos
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_transferencia_grupo();

COMMIT;
