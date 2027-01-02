-- ============================================================================
-- CierreMes — FR-15.5 Categoría de sistema "Nota de crédito"
-- Issue #75. Sobre 001..025; no edita migraciones anteriores.
-- Aditiva e idempotente. No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
--   1. ck_categorias_clave_sistema admite 'nota_credito'.
--   2. crear_categorias_sistema(uuid) suma "Nota de crédito" (Ingreso).
--      crear_categorias_por_defecto (010) la llama: pasa de 13 a 14.
--   3. Protección: la da trg_categorias_sistema_protegida (010/016), que ya
--      cubre toda fila con clave_sistema. No se redefine.
--   4. Backfill de usuarios no borrados. Si ya existe una categoría común
--      "Nota de crédito" de Ingreso, no se toca: la de sistema se crea como
--      "Nota de crédito (sistema)".
--
-- No restringe el uso de la categoría en movimientos manuales (sin decidir).
-- ============================================================================

BEGIN;

ALTER TABLE categorias DROP CONSTRAINT IF EXISTS ck_categorias_clave_sistema;
ALTER TABLE categorias
  ADD CONSTRAINT ck_categorias_clave_sistema
  CHECK (clave_sistema IS NULL
         OR clave_sistema IN ('transferencia_interna', 'transferencia_terceros',
                              'nota_credito'));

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
      ('Transferencia a terceros','Egreso',  '#f97316', 'pi-send',     'transferencia_terceros', 3),
      ('Nota de crédito',         'Ingreso', '#10b981', 'pi-replay',   'nota_credito',           4)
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

DO $$
DECLARE
  r       record;
  v_total integer := 0;
BEGIN
  FOR r IN SELECT u.id FROM usuarios u WHERE u.deleted_at IS NULL ORDER BY u.id
  LOOP
    v_total := v_total + crear_categorias_sistema(r.id);
  END LOOP;
  RAISE NOTICE 'Backfill FR-15.5: % categorías de sistema creadas', v_total;
END $$;

COMMIT;
