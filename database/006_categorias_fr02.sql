-- ============================================================================
-- CierreMes / cierremes-app-back — 006_categorias_fr02.sql
-- Issue #33 — FR-02 Categorías, sobre el esquema de 001/004/005.
-- Aditiva e idempotente. PostgreSQL 14+/15+.
--
-- Agrega:
--   1. categorias.padre_id (un nivel, mismo usuario y tipo)
--   2. categorias.archivada_en (archivar != soft delete)
--   3. FK compuesta del padre, CHECK de no ser padre de sí misma
--   4. índices de jerarquía y de categorías activas
--   5. función crear_categorias_por_defecto(uuid): las 10 de FR-02
--   6. triggers de integridad:
--      CM003 cambio de tipo con movimientos
--      CM004 borrado (soft o físico) con movimientos
--      CM005 jerarquía inválida (otro tenant, otro tipo, dos niveles)
--      CM006 movimiento nuevo o mudado a categoría archivada o eliminada
--
-- Códigos SQLSTATE personalizados para que la API responda con 4xx y no 500:
--   CM003 -> 400 (mismo contrato que hoy: "no se puede cambiar el tipo")
--   CM004 -> 409 (igual que ACCOUNT_HAS_MOVEMENTS en cuentas)
--   CM005 -> 400 (datos inválidos del formulario)
--   CM006 -> 409 (la categoría ya no admite movimientos)
--
-- La unicidad de nombre sigue siendo la de 001:
--   uq_categorias_nombre_usuario (usuario_id, tipo, lower(nombre))
--   WHERE deleted_at IS NULL
-- Incluye las archivadas, igual que en cuentas: reutilizar el nombre
-- confundiría el historial. No se toca.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1-3. Columnas nuevas y restricciones
-- ---------------------------------------------------------------------------
ALTER TABLE categorias ADD COLUMN IF NOT EXISTS padre_id uuid;
ALTER TABLE categorias ADD COLUMN IF NOT EXISTS archivada_en timestamptz;

ALTER TABLE categorias DROP CONSTRAINT IF EXISTS ck_categorias_padre_no_self;
ALTER TABLE categorias
  ADD CONSTRAINT ck_categorias_padre_no_self
  CHECK (padre_id IS NULL OR padre_id <> id);

-- FK compuesta: el padre existe, es del mismo usuario y del mismo tipo.
-- Se apoya en uq_categorias_id_tipo_usuario (id, tipo, usuario_id) de 001.
-- Si el padre cambia de tipo y tiene hijos, la FK lo impide (NO ACTION).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fk_categorias_padre'
       AND conrelid = 'categorias'::regclass
  ) THEN
    ALTER TABLE categorias
      ADD CONSTRAINT fk_categorias_padre
      FOREIGN KEY (padre_id, tipo, usuario_id)
      REFERENCES categorias (id, tipo, usuario_id)
      ON DELETE RESTRICT
      ON UPDATE NO ACTION;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Índices
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS ix_categorias_padre
  ON categorias (padre_id)
  WHERE padre_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_categorias_usuario_activas
  ON categorias (usuario_id, tipo)
  WHERE deleted_at IS NULL AND archivada_en IS NULL;

-- ---------------------------------------------------------------------------
-- 6a. AC-02.3: no cambiar el tipo si tiene movimientos.
--     La FK fk_mov_categoria ya lo impide (23503); este trigger da el mensaje
--     claro y un código estable. Cuenta también los movimientos soft-deleted,
--     igual que CategoriaRepository.tieneMovimientos.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_categorias_tipo_con_movimientos()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tipo IS DISTINCT FROM OLD.tipo
     AND EXISTS (SELECT 1 FROM movimientos m WHERE m.categoria_id = OLD.id) THEN
    RAISE EXCEPTION
      'No se puede cambiar el tipo de una categoría con movimientos'
      USING ERRCODE = 'CM003';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categorias_tipo_con_movimientos ON categorias;
CREATE TRIGGER trg_categorias_tipo_con_movimientos
BEFORE UPDATE OF tipo ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_tipo_con_movimientos();

-- ---------------------------------------------------------------------------
-- 6b. AC-02.4: no borrar una categoría con movimientos (soft delete ni
--     físico). La API debe ofrecer reasignar o archivar. El borrado lógico
--     se revalida con la fila ya bloqueada, así una comprobación vieja no
--     deja movimientos apuntando a una categoría borrada.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_categorias_no_borrar_con_movimientos()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM movimientos m WHERE m.categoria_id = OLD.id) THEN
      RAISE EXCEPTION
        'La categoría tiene movimientos: reasignalos a otra o archivala'
        USING ERRCODE = 'CM004';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.deleted_at IS NOT NULL
     AND OLD.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM movimientos m WHERE m.categoria_id = OLD.id) THEN
    RAISE EXCEPTION
      'La categoría tiene movimientos: reasignalos a otra o archivala'
      USING ERRCODE = 'CM004';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categorias_no_borrar_con_movimientos ON categorias;
CREATE TRIGGER trg_categorias_no_borrar_con_movimientos
BEFORE UPDATE OF deleted_at ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_no_borrar_con_movimientos();

DROP TRIGGER IF EXISTS trg_categorias_no_eliminar_con_movimientos ON categorias;
CREATE TRIGGER trg_categorias_no_eliminar_con_movimientos
BEFORE DELETE ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_no_borrar_con_movimientos();

-- ---------------------------------------------------------------------------
-- 6c. Jerarquía de un solo nivel: padre del mismo usuario y tipo, que exista,
--     no esté borrado/archivado, no tenga padre y no tenga hijos.
--     Bloquea padre y propia fila en orden de id para que dos altas
--     concurrentes no creen un segundo nivel.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_categorias_jerarquia()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_padre_padre  uuid;
  v_padre_usuario uuid;
  v_padre_tipo   varchar(10);
  v_padre_borrada timestamptz;
  v_padre_archivada timestamptz;
BEGIN
  IF NEW.padre_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.padre_id = NEW.id THEN
    RAISE EXCEPTION 'Una categoría no puede ser su propio padre'
      USING ERRCODE = 'CM005';
  END IF;

  PERFORM 1 FROM categorias
    WHERE id IN (NEW.padre_id, NEW.id)
    ORDER BY id
    FOR NO KEY UPDATE;

  SELECT c.padre_id, c.usuario_id, c.tipo, c.deleted_at, c.archivada_en
    INTO v_padre_padre, v_padre_usuario, v_padre_tipo,
         v_padre_borrada, v_padre_archivada
    FROM categorias c
   WHERE c.id = NEW.padre_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La categoría padre no existe'
      USING ERRCODE = 'CM005';
  END IF;

  IF v_padre_usuario <> NEW.usuario_id THEN
    RAISE EXCEPTION 'La categoría padre debe ser del mismo usuario'
      USING ERRCODE = 'CM005';
  END IF;

  IF v_padre_tipo <> NEW.tipo THEN
    RAISE EXCEPTION 'La categoría padre debe ser del mismo tipo (ingreso o egreso)'
      USING ERRCODE = 'CM005';
  END IF;

  IF v_padre_borrada IS NOT NULL THEN
    RAISE EXCEPTION 'La categoría padre está eliminada'
      USING ERRCODE = 'CM005';
  END IF;

  IF v_padre_archivada IS NOT NULL THEN
    RAISE EXCEPTION 'La categoría padre está archivada'
      USING ERRCODE = 'CM005';
  END IF;

  IF v_padre_padre IS NOT NULL THEN
    RAISE EXCEPTION 'Solo se permite un nivel de categorías'
      USING ERRCODE = 'CM005';
  END IF;

  IF EXISTS (
    SELECT 1 FROM categorias c
     WHERE c.padre_id = NEW.id
       AND c.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'La categoría ya tiene subcategorías: no puede tener padre'
      USING ERRCODE = 'CM005';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categorias_jerarquia ON categorias;
CREATE TRIGGER trg_categorias_jerarquia
BEFORE INSERT OR UPDATE OF padre_id ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_jerarquia();

-- ---------------------------------------------------------------------------
-- 6d. Un movimiento no puede nacer ni mudarse a una categoría eliminada o
--     archivada. Editar un movimiento que ya estaba en una categoría que se
--     archivó después sigue permitido (no cambia categoria_id).
--     Bloqueo en orden de id para no chocar con los triggers de cuenta (005).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_categoria_valida()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cambia_categoria boolean;
  v_deleted_at       timestamptz;
  v_archivada_en     timestamptz;
BEGIN
  v_cambia_categoria := TG_OP = 'INSERT'
    OR NEW.categoria_id IS DISTINCT FROM OLD.categoria_id;

  IF TG_OP = 'UPDATE' AND NEW.categoria_id IS DISTINCT FROM OLD.categoria_id THEN
    PERFORM 1 FROM categorias
      WHERE id IN (OLD.categoria_id, NEW.categoria_id)
      ORDER BY id
      FOR NO KEY UPDATE;
  ELSE
    PERFORM 1 FROM categorias
      WHERE id = NEW.categoria_id
      FOR NO KEY UPDATE;
  END IF;

  SELECT c.deleted_at, c.archivada_en
    INTO v_deleted_at, v_archivada_en
    FROM categorias c
   WHERE c.id = NEW.categoria_id;

  -- Si no existe, deja pasar: la FK fk_mov_categoria lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION
      'La categoría está eliminada: no se pueden crear ni mover movimientos a ella'
      USING ERRCODE = 'CM006';
  END IF;

  IF v_archivada_en IS NOT NULL AND v_cambia_categoria THEN
    RAISE EXCEPTION
      'La categoría está archivada: no admite movimientos nuevos'
      USING ERRCODE = 'CM006';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_categoria_valida ON movimientos;
CREATE TRIGGER trg_movimientos_categoria_valida
BEFORE INSERT OR UPDATE OF categoria_id ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_categoria_valida();

-- ---------------------------------------------------------------------------
-- 5. Categorías por defecto (FR-02 / AC-02.1).
--    La app la llama al registrar un usuario, dentro de la misma transacción
--    si es posible. Es idempotente: si ya existen, no duplica ni falla.
--    No es un trigger de usuarios a propósito: los seeds y las pruebas que
--    crean usuarios con categorías propias fallarían por duplicado.
--    Colores e íconos son los mismos del seed de dev.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION crear_categorias_por_defecto(p_usuario_id uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_insertadas integer;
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
  RETURN v_insertadas;
END;
$$;

GRANT EXECUTE ON FUNCTION crear_categorias_por_defecto(uuid) TO cierremes_app;

COMMIT;
