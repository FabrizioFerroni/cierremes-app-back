-- ---------------------------------------------------------------------------
-- 023 - FR-15.3: pago de resumen de tarjeta de crédito
--
-- Un pago es una operación entre dos cuentas, pero NO es un egreso del mes:
--   1. movimientos.tipo admite 'pago_tarjeta' (la columna pasa a varchar(20)).
--   2. Cada pago genera dos movimientos 'pago_tarjeta' enlazados desde
--      pagos_tarjeta: uno en la cuenta de origen (baja el saldo) y otro en
--      la tarjeta (baja la deuda).
--   3. categoria_id es NULL solo para ese tipo (CHECK).
--   4. pagos_tarjeta.transferencia_id pasa a ser opcional; el respaldo del
--      pago se valida con las dos patas (movimiento_origen_id y
--      movimiento_tarjeta_id).
--   5. vw_movimientos_saldo (fuente única de saldo y deuda): la pata de la
--      tarjeta suma (reduce la deuda), la de la cuenta origen resta.
--
-- Cambiar el tipo de columna exige soltar y recrear las vistas que dependen
-- de movimientos.tipo; se guardan sus definiciones, permisos y comentarios.
-- Los pagos con fecha futura se rechazan en la API (sin pagos programados).
-- ---------------------------------------------------------------------------
BEGIN;

-- 1. Guardar y soltar las vistas que dependen de movimientos.tipo
CREATE TEMP TABLE tmp_vistas_023 (
  oid_vista  oid PRIMARY KEY,
  nombre     text    NOT NULL,
  nivel      integer NOT NULL,
  definicion text    NOT NULL,
  permisos   text[]  NOT NULL,
  comentario text
) ON COMMIT DROP;

DO $$
DECLARE
  v RECORD;
BEGIN
  INSERT INTO tmp_vistas_023 (oid_vista, nombre, nivel, definicion, permisos, comentario)
  WITH RECURSIVE dep (oid_vista, nivel) AS (
    SELECT DISTINCT
      RW.ev_class,
      1
      FROM pg_depend AS PD
      INNER JOIN pg_rewrite AS RW ON RW.oid = PD.objid
      INNER JOIN pg_attribute AS AT ON AT.attrelid = PD.refobjid
                                   AND AT.attnum = PD.refobjsubid
     WHERE PD.classid = 'pg_rewrite'::REGCLASS
       AND PD.refobjid = 'public.movimientos'::REGCLASS
       AND AT.attname = 'tipo'
       AND RW.ev_class <> PD.refobjid
    UNION
    SELECT
      RW.ev_class,
      D.nivel + 1
      FROM dep AS D
      INNER JOIN pg_depend AS PD ON PD.refobjid = D.oid_vista
      INNER JOIN pg_rewrite AS RW ON RW.oid = PD.objid
     WHERE PD.classid = 'pg_rewrite'::REGCLASS
       AND RW.ev_class <> D.oid_vista
  )
  SELECT
    D.oid_vista,
    D.oid_vista::REGCLASS::text,
    MAX(D.nivel),
    PG_GET_VIEWDEF(D.oid_vista),
    COALESCE(
      (
        SELECT
          ARRAY_AGG(
            FORMAT(
              'GRANT %s ON %s TO %s',
              AC.privilege_type,
              D.oid_vista::REGCLASS::text,
              CASE
                WHEN AC.grantee = 0 THEN 'PUBLIC'
                ELSE QUOTE_IDENT(PG_GET_USERBYID(AC.grantee))
              END
            )
          )
          FROM PG_CLASS AS CL
          CROSS JOIN LATERAL ACLEXPLODE(CL.relacl) AS AC
         WHERE CL.oid = D.oid_vista
           AND AC.grantee <> CL.relowner
      ),
      ARRAY[]::text[]
    ),
    OBJ_DESCRIPTION(D.oid_vista, 'pg_class')
    FROM dep AS D
   GROUP BY D.oid_vista;

  FOR v IN
    SELECT nombre FROM tmp_vistas_023 ORDER BY nivel DESC, nombre
  LOOP
    EXECUTE 'DROP VIEW ' || v.nombre;
  END LOOP;
END
$$;

-- 2. movimientos: tipo 'pago_tarjeta' y categoría opcional solo para él
-- El trigger "UPDATE OF tipo" bloquea el cambio de tipo: se suelta y se recrea igual.
DROP TRIGGER IF EXISTS trg_movimientos_categoria_tipo ON movimientos;

ALTER TABLE movimientos ALTER COLUMN tipo TYPE varchar(20);

CREATE TRIGGER trg_movimientos_categoria_tipo
BEFORE INSERT OR UPDATE OF categoria_id, tipo, usuario_id ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_categoria_tipo();

ALTER TABLE movimientos DROP CONSTRAINT IF EXISTS ck_mov_tipo;
ALTER TABLE movimientos
  ADD CONSTRAINT ck_mov_tipo
  CHECK (tipo IN ('Ingreso', 'Egreso', 'pago_tarjeta'));

ALTER TABLE movimientos ALTER COLUMN categoria_id DROP NOT NULL;
ALTER TABLE movimientos DROP CONSTRAINT IF EXISTS ck_mov_categoria_segun_tipo;
ALTER TABLE movimientos
  ADD CONSTRAINT ck_mov_categoria_segun_tipo
  CHECK ((tipo = 'pago_tarjeta') = (categoria_id IS NULL));

-- 3. vw_movimientos_saldo: la pata de la tarjeta reduce la deuda
CREATE VIEW vw_movimientos_saldo AS
SELECT
  MO.id,
  'movimiento'::varchar(12) AS origen,
  MO.usuario_id,
  btrim(US.nombre || ' ' || US.apellido)::text AS usuario_nombre,
  MO.cuenta_id,
  CU.nombre::varchar(80) AS cuenta_nombre,
  MO.categoria_id,
  MO.tipo::varchar(20) AS tipo,
  CASE
    WHEN MO.tipo = 'Ingreso' THEN 'aumentar'
    WHEN MO.tipo = 'pago_tarjeta' AND CU.tipo = 'Tarjeta de crédito' THEN 'aumentar'
    ELSE 'disminuir'
  END::varchar(10) AS direccion,
  MO.fecha,
  MO.concepto,
  NULL::text AS motivo,
  MO.nota,
  MO.importe,
  CASE
    WHEN MO.tipo = 'Ingreso' THEN MO.importe
    WHEN MO.tipo = 'pago_tarjeta' AND CU.tipo = 'Tarjeta de crédito' THEN MO.importe
    ELSE -MO.importe
  END::numeric(18,2) AS importe_firmado,
  MO.estado,
  MO.moneda,
  MO.contraparte,
  MO.alias_cbu,
  MO.transferencia_tipo,
  MO.transferencia_id,
  MO.tipo_cambio,
  MO.fecha_tipo_cambio,
  MO.moneda_base_tc,
  MO.tipo_cambio_origen,
  MO.created_at,
  MO.updated_at,
  MO.deleted_at
FROM movimientos AS MO
INNER JOIN usuarios AS US ON US.id = MO.usuario_id
INNER JOIN cuentas AS CU ON CU.id = MO.cuenta_id

UNION ALL

SELECT
  AJ.id,
  'ajuste'::varchar(12) AS origen,
  AJ.usuario_id,
  btrim(US.nombre || ' ' || US.apellido)::text AS usuario_nombre,
  AJ.cuenta_id,
  CU.nombre::varchar(80) AS cuenta_nombre,
  NULL::uuid AS categoria_id,
  'Ajuste'::varchar(20) AS tipo,
  AJ.direccion,
  AJ.fecha,
  AJ.motivo AS concepto,
  AJ.motivo,
  AJ.nota,
  AJ.importe,
  CASE AJ.direccion
    WHEN 'aumentar' THEN AJ.importe
    ELSE -AJ.importe
  END::numeric(18,2) AS importe_firmado,
  1::smallint AS estado,
  CU.moneda,
  NULL::text AS contraparte,
  NULL::text AS alias_cbu,
  NULL::varchar(8) AS transferencia_tipo,
  NULL::uuid AS transferencia_id,
  NULL::numeric(18,8) AS tipo_cambio,
  NULL::date AS fecha_tipo_cambio,
  NULL::char(3) AS moneda_base_tc,
  NULL::varchar(8) AS tipo_cambio_origen,
  AJ.created_at,
  AJ.updated_at,
  AJ.deleted_at
FROM ajustes_saldo AS AJ
INNER JOIN usuarios AS US ON US.id = AJ.usuario_id
INNER JOIN cuentas AS CU ON CU.id = AJ.cuenta_id;

COMMENT ON VIEW vw_movimientos_saldo IS
  'Ledger único FR-16: movimientos y ajustes_saldo normalizados; fuente del saldo, historial y reportes. El pago de tarjeta (FR-15.3) suma en la tarjeta y resta en la cuenta de origen.';

-- 4. Recrear el resto de las vistas con su definición guardada
DO $$
DECLARE
  v RECORD;
  p text;
BEGIN
  FOR v IN
    SELECT * FROM tmp_vistas_023
     WHERE nombre <> 'vw_movimientos_saldo'
     ORDER BY nivel, nombre
  LOOP
    EXECUTE 'CREATE VIEW ' || v.nombre || ' AS ' || v.definicion;
    IF v.comentario IS NOT NULL THEN
      EXECUTE FORMAT('COMMENT ON VIEW %s IS %L', v.nombre, v.comentario);
    END IF;
    FOREACH p IN ARRAY v.permisos LOOP
      EXECUTE p;
    END LOOP;
  END LOOP;

  SELECT * INTO v FROM tmp_vistas_023 WHERE nombre = 'vw_movimientos_saldo';
  IF FOUND THEN
    FOREACH p IN ARRAY v.permisos LOOP
      EXECUTE p;
    END LOOP;
  END IF;
END
$$;

-- 5. pagos_tarjeta: patas del pago en lugar de transferencia interna
ALTER TABLE pagos_tarjeta ALTER COLUMN transferencia_id DROP NOT NULL;

ALTER TABLE pagos_tarjeta
  ADD COLUMN IF NOT EXISTS movimiento_origen_id  uuid,
  ADD COLUMN IF NOT EXISTS movimiento_tarjeta_id uuid;

ALTER TABLE pagos_tarjeta
  DROP CONSTRAINT IF EXISTS fk_pagos_tarjeta_mov_origen,
  DROP CONSTRAINT IF EXISTS fk_pagos_tarjeta_mov_tarjeta,
  DROP CONSTRAINT IF EXISTS uq_pagos_tarjeta_mov_origen,
  DROP CONSTRAINT IF EXISTS uq_pagos_tarjeta_mov_tarjeta,
  DROP CONSTRAINT IF EXISTS ck_pagos_tarjeta_respaldo;

ALTER TABLE pagos_tarjeta
  ADD CONSTRAINT fk_pagos_tarjeta_mov_origen
    FOREIGN KEY (movimiento_origen_id) REFERENCES movimientos (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_pagos_tarjeta_mov_tarjeta
    FOREIGN KEY (movimiento_tarjeta_id) REFERENCES movimientos (id) ON DELETE RESTRICT,
  ADD CONSTRAINT uq_pagos_tarjeta_mov_origen UNIQUE (movimiento_origen_id),
  ADD CONSTRAINT uq_pagos_tarjeta_mov_tarjeta UNIQUE (movimiento_tarjeta_id),
  ADD CONSTRAINT ck_pagos_tarjeta_respaldo
    CHECK (
      (
        transferencia_id IS NOT NULL
        AND movimiento_origen_id IS NULL
        AND movimiento_tarjeta_id IS NULL
      )
      OR (
        transferencia_id IS NULL
        AND movimiento_origen_id IS NOT NULL
        AND movimiento_tarjeta_id IS NOT NULL
      )
    );

CREATE OR REPLACE FUNCTION trg_pagos_tarjeta_transferencia()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.transferencia_id IS NULL THEN
    IF NOT EXISTS (
      SELECT
        1
        FROM movimientos AS MO
        INNER JOIN movimientos AS MT ON MT.id = NEW.movimiento_tarjeta_id
       WHERE MO.id = NEW.movimiento_origen_id
         AND MO.usuario_id = NEW.usuario_id
         AND MT.usuario_id = NEW.usuario_id
         AND MO.tipo = 'pago_tarjeta'
         AND MT.tipo = 'pago_tarjeta'
         AND MO.cuenta_id = NEW.cuenta_origen_id
         AND MT.cuenta_id = NEW.tarjeta_id
         AND MO.importe = NEW.importe_pagado
         AND MO.moneda = NEW.moneda_origen
         AND MT.importe = NEW.importe_aplicado
         AND MT.moneda = NEW.moneda_aplicada
         AND MO.fecha = NEW.fecha
         AND MT.fecha = NEW.fecha
         AND MO.estado = 1
         AND MT.estado = 1
         AND MO.deleted_at IS NULL
         AND MT.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION
        'El pago debe estar respaldado por dos movimientos de pago: uno en la cuenta origen y otro en la tarjeta'
        USING ERRCODE = 'CM031';
    END IF;

    RETURN NEW;
  END IF;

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

-- Un pago expresado en USD desde una cuenta en ARS puede cancelar deuda en ARS:
-- misma moneda de cuenta y deuda, con el tipo de cambio y su fecha registrados.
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
    -- Misma moneda: tipo de cambio 1, salvo un pago expresado en otra moneda
    -- y convertido (FR-15.3), que registra la fecha del tipo de cambio.
    IF NEW.tipo_cambio <> 1
       AND (
         NEW.fecha_tipo_cambio IS NULL
         OR NEW.moneda_origen <> 'ARS'
         OR NEW.importe_pagado <> NEW.importe_aplicado
       ) THEN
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

-- 6. Las patas de un pago no se editan ni se borran sueltas
CREATE OR REPLACE FUNCTION trg_movimientos_pago_tarjeta_protegido()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.tipo = 'pago_tarjeta'
     AND (
       (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
       OR (NEW.importe, NEW.cuenta_id, NEW.moneda, NEW.tipo, NEW.fecha, NEW.estado)
          IS DISTINCT FROM (OLD.importe, OLD.cuenta_id, OLD.moneda, OLD.tipo, OLD.fecha, OLD.estado)
     )
     AND EXISTS (
       SELECT
         1
         FROM pagos_tarjeta AS PT
        WHERE PT.movimiento_origen_id = OLD.id
           OR PT.movimiento_tarjeta_id = OLD.id
     ) THEN
    RAISE EXCEPTION
      'El movimiento pertenece a un pago de tarjeta: no se modifica por separado'
      USING ERRCODE = 'CM029';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientos_pago_tarjeta_protegido ON movimientos;
CREATE TRIGGER trg_movimientos_pago_tarjeta_protegido
BEFORE UPDATE ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_pago_tarjeta_protegido();

COMMIT;
