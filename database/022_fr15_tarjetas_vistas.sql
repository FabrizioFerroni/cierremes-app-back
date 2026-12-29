-- ============================================================================
-- CierreMes / cierremes-app-back — FR-15 Tarjetas: formato y vistas de cargos
-- Migración 022 (siguiente a 021_fr15_tarjetas.sql, que no se edita).
-- Issue #41. Aditiva e idempotente: solo CREATE OR REPLACE; no cambia datos,
-- columnas de las vistas ni comportamiento.
--   - vw_deuda_tarjeta y vw_presupuestos_progreso: LEFT JOIN LATERAL sobre
--     vw_cargos_tarjeta en lugar de EXISTS dentro de FILTER.
--   - vw_cuotas_por_terminar y el control de cuotas completas: COUNT(CU.id).
--   - El resto es reformateo de funciones creadas por la 021.
-- No aplicar a dev, stg ni prod sin OK de Fabrizio.
-- ============================================================================

BEGIN;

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

CREATE OR REPLACE FUNCTION trg_conciliaciones_tarjeta_validar()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM fn_validar_tarjeta_credito(NEW.tarjeta_id, NEW.usuario_id, FALSE);
  RETURN NEW;
END;
$$;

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

COMMIT;
