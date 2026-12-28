-- ============================================================================
-- CierreMes / cierremes-app-back — FR-11 borrado definitivo de cuenta
-- Migración prevista: 016 (siguiente a 015_fr11_perfil_preferencias.sql).
-- Issue #35. Requisito: requisitos-finanzas.md, FR-11 (AC-11.3).
-- Aditiva e idempotente. Sobre 001..015; no edita migraciones ni datos.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
--
-- Cambio:
--   Reemplaza la función trg_categorias_sistema_protegida() de 010 para
--   permitir el DELETE físico de categorías de sistema solo cuando la
--   transacción actual habilita el borrado definitivo de ESA cuenta:
--     SELECT set_config('cierremes.eliminando_cuenta',
--                       <usuario_id>::text, true);
--   El setting debe ser local a la transacción (tercer argumento true) y
--   coincidir exactamente con categorias.usuario_id. Sin setting, con otro
--   usuario o fuera de la transacción de borrado, el DELETE sigue fallando
--   con CM013. El resto de las protecciones de categorías de sistema
--   (borrado lógico, archivo, cambio de nombre/tipo/usuario/clave/padre)
--   queda igual.
--
-- Fuera de esta migración:
--   - Endpoint y orquestación del borrado definitivo (backend FR-11).
--   - Borrado de tablas hijas: el backend debe eliminar primero los datos
--     que referencian al usuario/categorías y recién después las categorías.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION trg_categorias_sistema_protegida()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.clave_sistema IS NOT NULL
       AND current_setting('cierremes.eliminando_cuenta', true) IS DISTINCT FROM OLD.usuario_id::TEXT THEN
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

-- El trigger de 010 apunta a la función por nombre; se recrea igual para
-- dejar explícita la definición completa en esta migración.
DROP TRIGGER IF EXISTS trg_categorias_sistema_protegida ON categorias;
CREATE TRIGGER trg_categorias_sistema_protegida
BEFORE UPDATE OR DELETE ON categorias
FOR EACH ROW EXECUTE FUNCTION trg_categorias_sistema_protegida();

COMMIT;
