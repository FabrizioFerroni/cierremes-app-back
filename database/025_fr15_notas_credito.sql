-- ============================================================================
-- CierreMes — FR-15.5 Anulación con nota de crédito por cuota pagada
-- Issue #75 (AC-15.8). Sobre 001..024; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Una nota de crédito por compra anulada. monto = suma de las cuotas pagadas.
-- No hay tabla puente: las cuotas de origen son las de compra_id en estado
-- 'pagada' (máximo 60), y quedan congeladas al existir la nota.
--
-- Orden en UNA transacción (las validaciones de coherencia son diferidas):
--   1. UPDATE compras_tarjeta SET estado='anulada', anulada_en=now()
--   2. UPDATE cuotas_tarjeta SET estado='anulada', anulada_en=now()
--        WHERE compra_id=? AND estado='pendiente'   (reemplaza el DELETE)
--   3. INSERT movimientos (Ingreso, estado 1, en la tarjeta)
--   4. INSERT notas_credito_tarjeta
--
-- Códigos:
--   CM028  DELETE físico, o cambio de cuotas/compra/movimiento con nota.
--   CM035  nota incoherente, o compra anulada con cuotas pagadas y sin nota.
--
-- Borrado definitivo de usuario: borrar notas_credito_tarjeta ANTES de
-- compras_tarjeta y de movimientos.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS notas_credito_tarjeta (
  id            uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id    uuid          NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id    uuid          NOT NULL,
  compra_id     uuid          NOT NULL,
  movimiento_id uuid          NOT NULL,
  moneda        char(3)       NOT NULL,
  monto         numeric(18,2) NOT NULL,
  fecha         date          NOT NULL,
  created_at    timestamptz   NOT NULL DEFAULT NOW(),

  CONSTRAINT ck_notas_credito_tarjeta_moneda CHECK (moneda IN ('ARS', 'USD')),
  CONSTRAINT ck_notas_credito_tarjeta_monto CHECK (monto > 0),
  CONSTRAINT uq_notas_credito_tarjeta_compra UNIQUE (compra_id),
  CONSTRAINT uq_notas_credito_tarjeta_movimiento UNIQUE (movimiento_id),
  CONSTRAINT fk_notas_credito_tarjeta_compra
    FOREIGN KEY (compra_id, usuario_id, tarjeta_id)
    REFERENCES compras_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT,
  CONSTRAINT fk_notas_credito_tarjeta_movimiento
    FOREIGN KEY (movimiento_id) REFERENCES movimientos (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_notas_credito_tarjeta_tarjeta_fecha
  ON notas_credito_tarjeta (tarjeta_id, fecha DESC);
CREATE INDEX IF NOT EXISTS ix_notas_credito_tarjeta_usuario
  ON notas_credito_tarjeta (usuario_id);

-- Bloquea compra y cuotas: un pago concurrente no cambia la suma.
CREATE OR REPLACE FUNCTION trg_notas_credito_tarjeta_bloquear()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM compras_tarjeta WHERE id = NEW.compra_id FOR NO KEY UPDATE;
  PERFORM 1 FROM cuotas_tarjeta WHERE compra_id = NEW.compra_id
    ORDER BY numero FOR NO KEY UPDATE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notas_credito_tarjeta_bloquear ON notas_credito_tarjeta;
CREATE TRIGGER trg_notas_credito_tarjeta_bloquear
BEFORE INSERT ON notas_credito_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_bloquear();

-- Mantiene la columna previa de compras_tarjeta (021) en sincronía.
CREATE OR REPLACE FUNCTION trg_notas_credito_tarjeta_enlazar()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE compras_tarjeta
     SET nota_credito_movimiento_id = NEW.movimiento_id, updated_at = NOW()
   WHERE id = NEW.compra_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notas_credito_tarjeta_enlazar ON notas_credito_tarjeta;
CREATE TRIGGER trg_notas_credito_tarjeta_enlazar
AFTER INSERT ON notas_credito_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_enlazar();

CREATE OR REPLACE FUNCTION trg_notas_credito_tarjeta_coherencia()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM compras_tarjeta AS CO
     WHERE CO.id = NEW.compra_id
       AND CO.estado = 'anulada'
       AND CO.moneda = NEW.moneda
       AND CO.nota_credito_movimiento_id = NEW.movimiento_id
  ) THEN
    RAISE EXCEPTION 'La nota de crédito exige la compra anulada y en la misma moneda'
      USING ERRCODE = 'CM035';
  END IF;

  IF EXISTS (
    SELECT 1 FROM cuotas_tarjeta
     WHERE compra_id = NEW.compra_id AND estado = 'pendiente'
  ) THEN
    RAISE EXCEPTION 'Quedan cuotas pendientes sin anular'
      USING ERRCODE = 'CM035';
  END IF;

  IF NEW.monto IS DISTINCT FROM (
    SELECT SUM(importe) FROM cuotas_tarjeta
     WHERE compra_id = NEW.compra_id AND estado = 'pagada'
  ) THEN
    RAISE EXCEPTION 'El monto debe ser igual a la suma de las cuotas pagadas'
      USING ERRCODE = 'CM035';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM movimientos AS MO
     WHERE MO.id = NEW.movimiento_id
       AND MO.usuario_id = NEW.usuario_id
       AND MO.cuenta_id = NEW.tarjeta_id
       AND MO.tipo = 'Ingreso'
       AND MO.importe = NEW.monto
       AND MO.moneda = NEW.moneda
       AND MO.fecha = NEW.fecha
       AND MO.estado = 1
       AND MO.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'La nota de crédito requiere un ingreso pagado en la tarjeta, con igual monto, moneda y fecha'
      USING ERRCODE = 'CM035';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notas_credito_tarjeta_coherencia ON notas_credito_tarjeta;
CREATE CONSTRAINT TRIGGER trg_notas_credito_tarjeta_coherencia
AFTER INSERT ON notas_credito_tarjeta
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_coherencia();

-- Anular una compra con cuotas pagadas exige la nota (AC-15.8).
CREATE OR REPLACE FUNCTION trg_compras_tarjeta_exige_nota()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
       SELECT 1 FROM cuotas_tarjeta
        WHERE compra_id = NEW.id AND estado = 'pagada')
     AND NOT EXISTS (
       SELECT 1 FROM notas_credito_tarjeta WHERE compra_id = NEW.id) THEN
    RAISE EXCEPTION 'Anular una compra con cuotas pagadas requiere una nota de crédito'
      USING ERRCODE = 'CM035';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compras_tarjeta_exige_nota ON compras_tarjeta;
CREATE CONSTRAINT TRIGGER trg_compras_tarjeta_exige_nota
AFTER UPDATE ON compras_tarjeta
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (NEW.estado = 'anulada' AND OLD.estado <> 'anulada')
EXECUTE FUNCTION trg_compras_tarjeta_exige_nota();

-- Sin DELETE físico (salvo el borrado definitivo del usuario).
CREATE OR REPLACE FUNCTION trg_tarjeta_sin_borrado_fisico()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF CURRENT_SETTING('cierremes.eliminando_cuenta', TRUE) = OLD.usuario_id::TEXT THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'No se permite el borrado físico en %: anulá el registro', TG_TABLE_NAME
    USING ERRCODE = 'CM028';
END;
$$;

DROP TRIGGER IF EXISTS trg_notas_credito_tarjeta_sin_borrado ON notas_credito_tarjeta;
CREATE TRIGGER trg_notas_credito_tarjeta_sin_borrado
BEFORE DELETE ON notas_credito_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_tarjeta_sin_borrado_fisico();

DROP TRIGGER IF EXISTS trg_compras_tarjeta_sin_borrado ON compras_tarjeta;
CREATE TRIGGER trg_compras_tarjeta_sin_borrado
BEFORE DELETE ON compras_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_tarjeta_sin_borrado_fisico();

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_sin_borrado ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_sin_borrado
BEFORE DELETE ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_tarjeta_sin_borrado_fisico();

-- La nota es inmutable, igual que sus cuotas, su compra y su movimiento.
CREATE OR REPLACE FUNCTION trg_notas_credito_tarjeta_inmutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'notas_credito_tarjeta' THEN
    RAISE EXCEPTION 'La nota de crédito no se modifica' USING ERRCODE = 'CM028';
  ELSIF TG_TABLE_NAME = 'cuotas_tarjeta' THEN
    IF EXISTS (SELECT 1 FROM notas_credito_tarjeta WHERE compra_id = OLD.compra_id) THEN
      RAISE EXCEPTION 'La compra tiene nota de crédito: sus cuotas no se modifican'
        USING ERRCODE = 'CM028';
    END IF;
  ELSIF TG_TABLE_NAME = 'compras_tarjeta' THEN
    IF (NEW.estado, NEW.importe_total, NEW.cantidad_cuotas, NEW.moneda, NEW.nota_credito_movimiento_id)
         IS DISTINCT FROM
       (OLD.estado, OLD.importe_total, OLD.cantidad_cuotas, OLD.moneda, OLD.nota_credito_movimiento_id)
       AND OLD.nota_credito_movimiento_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM notas_credito_tarjeta WHERE compra_id = OLD.id) THEN
      RAISE EXCEPTION 'La compra tiene nota de crédito: no se modifica'
        USING ERRCODE = 'CM028';
    END IF;
  ELSIF TG_TABLE_NAME = 'movimientos' THEN
    IF (NEW.usuario_id, NEW.cuenta_id, NEW.tipo, NEW.importe, NEW.moneda, NEW.fecha, NEW.estado, NEW.deleted_at)
         IS DISTINCT FROM
       (OLD.usuario_id, OLD.cuenta_id, OLD.tipo, OLD.importe, OLD.moneda, OLD.fecha, OLD.estado, OLD.deleted_at)
       AND EXISTS (SELECT 1 FROM notas_credito_tarjeta WHERE movimiento_id = OLD.id) THEN
      RAISE EXCEPTION 'El movimiento pertenece a una nota de crédito: no se modifica'
        USING ERRCODE = 'CM029';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notas_credito_tarjeta_inmutable ON notas_credito_tarjeta;
CREATE TRIGGER trg_notas_credito_tarjeta_inmutable
BEFORE UPDATE ON notas_credito_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_inmutable();

DROP TRIGGER IF EXISTS trg_cuotas_tarjeta_nota_inmutable ON cuotas_tarjeta;
CREATE TRIGGER trg_cuotas_tarjeta_nota_inmutable
BEFORE UPDATE ON cuotas_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_inmutable();

DROP TRIGGER IF EXISTS trg_compras_tarjeta_nota_inmutable ON compras_tarjeta;
CREATE TRIGGER trg_compras_tarjeta_nota_inmutable
BEFORE UPDATE ON compras_tarjeta
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_inmutable();

DROP TRIGGER IF EXISTS trg_movimientos_nota_credito_protegido ON movimientos;
CREATE TRIGGER trg_movimientos_nota_credito_protegido
BEFORE UPDATE ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_notas_credito_tarjeta_inmutable();

GRANT SELECT, INSERT ON notas_credito_tarjeta TO cierremes_app;

COMMENT ON TABLE notas_credito_tarjeta IS
  'FR-15.5: nota de crédito de una compra anulada; monto = suma de cuotas pagadas.';

COMMIT;
