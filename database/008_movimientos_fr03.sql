-- ============================================================================
-- CierreMes / cierremes-app-back — 008_movimientos_fr03.sql
-- Issue #34 — FR-03 Movimientos, sobre el esquema de 001/004/005/006/007.
-- Aditiva e idempotente. PostgreSQL 14+/15+.
--
-- Lo que ya cubría el esquema (no se toca):
--   - importe numeric(18,2) NOT NULL CHECK > 0 (siempre positivo)
--   - estado smallint 0/1 CHECK (0 = Pendiente, 1 = Pagado)
--   - fecha, concepto, cuenta, categoría, usuario, deleted_at
--   - saldo: solo Pagado y no borrado; recalcula en alta, edición, cambio de
--     cuenta/estado/importe/tipo, soft delete y restore (001)
--   - categoría del mismo usuario y tipo: FK compuesta fk_mov_categoria (001)
--   - cuenta del mismo usuario: FK compuesta fk_mov_cuenta (001)
--   - cuenta borrada: CM001 (005)
--   - categoría borrada o archivada: CM006 (006)
--
-- Lo que agrega esta migración:
--   1. movimientos.contraparte text NULL, CHECK no vacía
--   2. movimientos.nota text NULL
--   3. CM007: cuenta archivada no admite movimientos nuevos ni mudados
--   4. CM008: fecha futura solo con estado Pendiente
--   5. CM009: la categoría no corresponde al tipo o al usuario del movimiento
--      (mensaje claro de AC-03.5; la FK sigue siendo la garantía)
--
-- Decisiones:
--   - Editar un movimiento que ya estaba en una cuenta que se archivó después
--     sigue permitido (no se está creando ni mudando nada).
--   - Restaurar un movimiento borrado en una cuenta archivada sigue permitido:
--     AC-03.4 exige que restaurar vuelva a aplicar el saldo. Archivar impide
--     movimientos nuevos, no deshacer un borrado.
--   - La contraparte es opcional en FR-03. La obligatoriedad en transferencia
--     externa no se puede imponer todavía: el esquema no tiene marcador de
--     transferencia. Queda para FR-05 (ver 008_movimientos_fr03.md).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1-2. Columnas nuevas
-- ---------------------------------------------------------------------------
ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS contraparte text;
ALTER TABLE movimientos ADD COLUMN IF NOT EXISTS nota text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_mov_contraparte'
       AND conrelid = 'movimientos'::regclass
  ) THEN
    ALTER TABLE movimientos
      ADD CONSTRAINT ck_mov_contraparte
      CHECK (contraparte IS NULL OR btrim(contraparte) <> '');
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. CM007 — cuenta archivada: no admite altas ni cambio de cuenta.
--    Bloquea la cuenta en orden de id, igual que los triggers de 005/006,
--    para no cambiar el orden global de bloqueos (categoría -> cuenta).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_cuenta_activa()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cambia_cuenta boolean;
  v_archivada_en   timestamptz;
BEGIN
  v_cambia_cuenta := TG_OP = 'INSERT'
    OR NEW.cuenta_id IS DISTINCT FROM OLD.cuenta_id;

  IF NOT v_cambia_cuenta THEN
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

  SELECT c.archivada_en INTO v_archivada_en
    FROM cuentas c
   WHERE c.id = NEW.cuenta_id;

  -- Si no existe, deja pasar: la FK lanza 23503.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_archivada_en IS NOT NULL THEN
    RAISE EXCEPTION
      'La cuenta está archivada: no admite movimientos nuevos'
      USING ERRCODE = 'CM007';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_cuenta_activa ON movimientos;
CREATE TRIGGER trg_movimientos_cuenta_activa
BEFORE INSERT OR UPDATE OF cuenta_id ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_cuenta_activa();

-- ---------------------------------------------------------------------------
-- 4. CM008 — fecha futura solo si está Pendiente.
--    Usa la fecha de la sesión (current_date). La app debe fijar la zona
--    horaria del usuario en la conexión; hoy TZ=America/Argentina/Cordoba.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_fecha_futura()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.estado = 1 AND NEW.fecha > current_date THEN
    RAISE EXCEPTION
      'La fecha futura solo se permite con estado Pendiente'
      USING ERRCODE = 'CM008';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_fecha_futura ON movimientos;
CREATE TRIGGER trg_movimientos_fecha_futura
BEFORE INSERT OR UPDATE OF fecha, estado ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_fecha_futura();

-- ---------------------------------------------------------------------------
-- 5. CM009 — categoría del mismo tipo y usuario (AC-03.5).
--    Sin bloqueo: solo lee. La FK fk_mov_categoria es la garantía ante
--    carreras; este trigger existe para el mensaje explicativo.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_movimientos_categoria_tipo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_tipo       varchar(10);
  v_usuario_id uuid;
BEGIN
  SELECT c.tipo, c.usuario_id
    INTO v_tipo, v_usuario_id
    FROM categorias c
   WHERE c.id = NEW.categoria_id;

  IF NOT FOUND THEN
    RETURN NEW; -- la FK lanza 23503
  END IF;

  IF v_tipo IS DISTINCT FROM NEW.tipo THEN
    RAISE EXCEPTION
      'La categoría no corresponde al tipo del movimiento'
      USING ERRCODE = 'CM009';
  END IF;

  IF v_usuario_id IS DISTINCT FROM NEW.usuario_id THEN
    RAISE EXCEPTION
      'La categoría no pertenece al usuario del movimiento'
      USING ERRCODE = 'CM009';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_categoria_tipo ON movimientos;
CREATE TRIGGER trg_movimientos_categoria_tipo
BEFORE INSERT OR UPDATE OF categoria_id, tipo, usuario_id ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_categoria_tipo();

COMMIT;
