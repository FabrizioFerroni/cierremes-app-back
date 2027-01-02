// Registro de migraciones: aplica en orden solo los database/NNN_*.sql que
// faltan y los anota en schema_migrations (nombre, fecha, checksum).
// Uso:  npm run db:migrate
//       npm run db:migrate -- --registrar 004_cuentas_fr01.sql
const { createHash } = require('crypto');
const { readdirSync, readFileSync } = require('fs');
const { join } = require('path');

const AL_DIA = 'Base al día, sin migraciones pendientes';
// Migraciones: 001_nombre.sql. Los scripts *_verificacion.sql no lo son.
const ES_MIGRACION = /^\d{3}_.+\.sql$/;
const ES_VERIFICACION = /_verificacion\.sql$/;
// Evita que dos procesos migren a la vez.
const CLAVE_BLOQUEO = 727_001;

// Detectan una migración ya aplicada a mano (sin registro). Devuelven true si
// el esquema ya tiene sus cambios. Solo se consultan si el archivo no está
// registrado.
const DETECTORES = {
  '001_init.sql': `SELECT to_regclass('public.usuarios') IS NOT NULL
    AND to_regclass('public.cuentas') IS NOT NULL
    AND to_regclass('public.movimientos') IS NOT NULL AS aplicada`,
  '004_cuentas_fr01.sql': `SELECT count(*) = 3 AS aplicada
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cuentas'
      AND column_name IN ('color', 'archivada_en', 'limite_credito')`,
  '005_cuentas_borrado_carrera.sql': `SELECT count(*) = 2 AS aplicada
    FROM pg_trigger
    WHERE tgname IN ('trg_movimientos_cuenta_no_borrada',
                     'trg_cuentas_no_borrar_con_movimientos')
      AND tgrelid IN (to_regclass('public.movimientos'),
                      to_regclass('public.cuentas'))`,
  // Además de `aplicada`, lista lo que falta: a medias no se registra.
  '006_categorias_fr02.sql': `WITH objetos (nombre, existe) AS (
      SELECT 'columna categorias.' || c, EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'categorias'
            AND column_name = c)
        FROM unnest(ARRAY['padre_id', 'archivada_en']) AS c
      UNION ALL
      SELECT 'función crear_categorias_por_defecto',
        to_regprocedure('public.crear_categorias_por_defecto(uuid)') IS NOT NULL
      UNION ALL
      SELECT 'trigger ' || t.nombre, EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgname = t.nombre AND tgrelid = to_regclass(t.tabla)
            AND tgenabled <> 'D')
        FROM (VALUES
          ('trg_categorias_tipo_con_movimientos', 'public.categorias'),
          ('trg_categorias_no_borrar_con_movimientos', 'public.categorias'),
          ('trg_categorias_no_eliminar_con_movimientos', 'public.categorias'),
          ('trg_categorias_jerarquia', 'public.categorias'),
          ('trg_movimientos_categoria_valida', 'public.movimientos')
        ) AS t (nombre, tabla)
    )
    SELECT bool_and(existe) AS aplicada,
      CASE WHEN bool_or(existe)
        THEN array_agg(nombre) FILTER (WHERE NOT existe) END AS faltan
    FROM objetos`,
  '008_movimientos_fr03.sql': `SELECT count(*) = 5 AS aplicada
    FROM (
      SELECT column_name AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'movimientos'
        AND column_name IN ('contraparte', 'nota')
      UNION ALL
      SELECT tgname FROM pg_trigger
      WHERE tgrelid = to_regclass('public.movimientos') AND tgenabled <> 'D'
        AND tgname IN ('trg_movimientos_cuenta_activa',
                       'trg_movimientos_fecha_futura',
                       'trg_movimientos_categoria_tipo')
    ) t`,
  '009_movimientos_transferencias.sql': `SELECT count(*) = 4 AS aplicada
    FROM (
      SELECT column_name AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'movimientos'
        AND column_name = 'transferencia_tipo'
      UNION ALL
      SELECT conname FROM pg_constraint
      WHERE conrelid = to_regclass('public.movimientos')
        AND conname IN ('ck_mov_transferencia_tipo',
                        'ck_mov_transferencia_coherente',
                        'ck_mov_transferencia_externa_contraparte')
    ) t`,
  '010_fr05_transferencias.sql': `SELECT count(*) = 4 AS aplicada
    FROM (
      SELECT column_name AS n FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name = 'movimientos'
              AND column_name IN ('alias_cbu', 'transferencia_id'))
          OR (table_name = 'categorias' AND column_name = 'clave_sistema'))
      UNION ALL
      SELECT proname FROM pg_proc
      WHERE pronamespace = 'public'::regnamespace
        AND proname = 'crear_categorias_sistema'
    ) t`,
  '011_fr06_recurrentes.sql': `SELECT
	COUNT(*) = 4 AS aplicada
FROM (
	SELECT
		TA.table_name AS n
	FROM information_schema.tables AS TA
	WHERE TA.table_schema = 'public'
		AND TA.table_name IN ('recurrentes', 'procesos_recurrentes')
	UNION ALL
	SELECT
		CO.column_name
	FROM information_schema.columns AS CO
	WHERE CO.table_schema = 'public'
		AND CO.table_name = 'movimientos'
		AND CO.column_name IN ('recurrente_id', 'recurrente_fecha')
) AS XX`,
  '012_fr06_vista_vigentes.sql': `SELECT
	COUNT(*) = 1 AS aplicada
FROM information_schema.views AS VI
WHERE VI.table_schema = 'public'
	AND VI.table_name = 'vw_recurrentes_vigentes'`,
  '013_fr07_presupuestos.sql': `SELECT
	COUNT(*) = 3 AS aplicada
FROM (
	SELECT
		TA.table_name AS n
	FROM information_schema.tables AS TA
	WHERE TA.table_schema = 'public'
		AND TA.table_name = 'presupuestos'
	UNION ALL
	SELECT
		VI.table_name
	FROM information_schema.views AS VI
	WHERE VI.table_schema = 'public'
		AND VI.table_name = 'vw_presupuestos_progreso'
	UNION ALL
	SELECT
		PO.proname
	FROM pg_proc AS PO
	WHERE PO.pronamespace = 'public'::REGNAMESPACE
		AND PO.proname = 'copiar_presupuestos_mes'
) AS XX`,
  '014_fr10_multimoneda.sql': `SELECT
	COUNT(*) = 6 AS aplicada
FROM (
	SELECT
		TA.table_name AS n
	FROM information_schema.tables AS TA
	WHERE TA.table_schema = 'public'
		AND TA.table_name = 'tipos_cambio'
	UNION ALL
	SELECT
		CO.table_name || '.' || CO.column_name
	FROM information_schema.columns AS CO
	WHERE CO.table_schema = 'public'
		AND (
			(CO.table_name = 'usuarios' AND CO.column_name = 'moneda_base')
			OR (CO.table_name = 'movimientos' AND CO.column_name IN ('moneda', 'tipo_cambio'))
		)
	UNION ALL
	SELECT
		VI.table_name
	FROM information_schema.views AS VI
	WHERE VI.table_schema = 'public'
		AND VI.table_name IN ('vw_movimientos_consolidado', 'vw_transferencias_cambio')
) AS XX`,
  '015_fr11_perfil_preferencias.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'columna usuarios.' || CO.column_name,
		TRUE
	FROM information_schema.columns AS CO
	WHERE CO.table_schema = 'public'
		AND CO.table_name = 'usuarios'
		AND CO.column_name IN ('zona_horaria', 'formato_fecha', 'dia_inicio_mes')
	UNION ALL
	SELECT
		'columna presupuestos.' || CO.column_name,
		TRUE
	FROM information_schema.columns AS CO
	WHERE CO.table_schema = 'public'
		AND CO.table_name = 'presupuestos'
		AND CO.column_name IN ('periodo_inicio', 'periodo_fin')
	UNION ALL
	SELECT
		'función ' || PO.proname,
		TRUE
	FROM pg_proc AS PO
	WHERE PO.pronamespace = 'public'::REGNAMESPACE
		AND PO.proname IN ('inicio_periodo_mes', 'fin_periodo_mes')
	UNION ALL
	SELECT
		'vista ' || VI.table_name,
		TRUE
	FROM information_schema.views AS VI
	WHERE VI.table_schema = 'public'
		AND VI.table_name = 'vw_movimientos_periodo'
	UNION ALL
	SELECT
		'trigger ' || TG.tgname,
		TRUE
	FROM pg_trigger AS TG
	WHERE TG.tgname IN ('trg_usuarios_zona_horaria', 'trg_presupuestos_periodo')
		AND TG.tgrelid IN (to_regclass('public.usuarios'), to_regclass('public.presupuestos'))
		AND TG.tgenabled <> 'D'
	UNION ALL
	SELECT
		'constraint ' || CO.conname,
		TRUE
	FROM pg_constraint AS CO
	WHERE CO.conname IN (
		'ck_usuarios_dia_inicio_mes',
		'ck_usuarios_formato_fecha',
		'ck_presupuestos_periodo_fin',
		'ck_presupuestos_mes_coherente'
	)
		AND CO.conrelid IN (to_regclass('public.usuarios'), to_regclass('public.presupuestos'))
)
SELECT
	COUNT(*) = 14 AS aplicada
FROM objetos`,
  '016_fr11_borrado_cuenta_categorias_sistema.sql': `SELECT
	EXISTS (
		SELECT
			1
		FROM pg_proc AS PO
		INNER JOIN pg_trigger AS TG ON TG.tgfoid = PO.oid
		WHERE PO.pronamespace = 'public'::REGNAMESPACE
			AND PO.proname = 'trg_categorias_sistema_protegida'
			AND PO.prosrc LIKE '%cierremes.eliminando_cuenta%'
			AND TG.tgname = 'trg_categorias_sistema_protegida'
			AND TG.tgrelid = to_regclass('public.categorias')
			AND TG.tgenabled <> 'D'
	) AS aplicada`,
  '017_fr12_configuracion_inicial.sql': `SELECT
	EXISTS (
		SELECT
			1
		FROM information_schema.columns AS CO
		WHERE CO.table_schema = 'public'
			AND CO.table_name = 'usuarios'
			AND CO.column_name = 'configuracion_inicial_at'
			AND CO.data_type = 'timestamp with time zone'
			AND CO.is_nullable = 'YES'
	) AS aplicada`,
  '018_fr12_bloqueo_login.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'columna usuarios.intentos_fallidos',
		EXISTS (
			SELECT
				1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'usuarios'
				AND CO.column_name = 'intentos_fallidos'
				AND CO.data_type = 'integer'
				AND CO.is_nullable = 'NO'
				AND CO.column_default = '0'
		)
	UNION ALL
	SELECT
		'columna usuarios.bloqueado_hasta',
		EXISTS (
			SELECT
				1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'usuarios'
				AND CO.column_name = 'bloqueado_hasta'
				AND CO.data_type = 'timestamp with time zone'
				AND CO.is_nullable = 'YES'
				AND CO.column_default IS NULL
		)
	UNION ALL
	SELECT
		'constraint ck_usuarios_intentos_fallidos',
		EXISTS (
			SELECT
				1
			FROM pg_constraint AS CO
			WHERE CO.conname = 'ck_usuarios_intentos_fallidos'
				AND CO.conrelid = to_regclass('public.usuarios')
				AND CO.contype = 'c'
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
  '019_fr16_ajustes_saldo.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'tabla ajustes_saldo',
		to_regclass('public.ajustes_saldo') IS NOT NULL
	UNION ALL
	SELECT
		'columna ajustes_saldo.' || E.col,
		EXISTS (
			SELECT
				1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'ajustes_saldo'
				AND CO.column_name = E.col
				AND CO.data_type = E.tipo
				AND CO.is_nullable = E.nul
				AND CO.column_default IS NOT DISTINCT FROM E.defecto
				AND (E.precision IS NULL OR CO.numeric_precision = E.precision)
				AND (E.escala IS NULL OR CO.numeric_scale = E.escala)
				AND (E.largo IS NULL OR CO.character_maximum_length = E.largo)
		)
	FROM (VALUES
		('id'::text, 'uuid'::text, 'NO'::text, 'gen_random_uuid()'::text, NULL::int, NULL::int, NULL::int),
		('usuario_id', 'uuid', 'NO', NULL, NULL, NULL, NULL),
		('cuenta_id', 'uuid', 'NO', NULL, NULL, NULL, NULL),
		('importe', 'numeric', 'NO', NULL, 18, 2, NULL),
		('direccion', 'character varying', 'NO', NULL, NULL, NULL, 10),
		('fecha', 'date', 'NO', NULL, NULL, NULL, NULL),
		('motivo', 'text', 'NO', NULL, NULL, NULL, NULL),
		('nota', 'text', 'YES', NULL, NULL, NULL, NULL),
		('created_at', 'timestamp with time zone', 'NO', 'now()', NULL, NULL, NULL),
		('updated_at', 'timestamp with time zone', 'NO', 'now()', NULL, NULL, NULL),
		('deleted_at', 'timestamp with time zone', 'YES', NULL, NULL, NULL, NULL)
	) AS E(col, tipo, nul, defecto, precision, escala, largo)
	UNION ALL
	SELECT
		'constraint ' || X.nombre,
		EXISTS (
			SELECT
				1
			FROM pg_constraint AS CO
			WHERE CO.conname = X.nombre
				AND CO.conrelid = to_regclass(X.tabla)
				AND CO.contype = X.tipo
		)
	FROM (VALUES
		('ajustes_saldo_pkey', 'ajustes_saldo', 'p'),
		('ck_ajustes_importe', 'ajustes_saldo', 'c'),
		('ck_ajustes_direccion', 'ajustes_saldo', 'c'),
		('ck_ajustes_motivo', 'ajustes_saldo', 'c'),
		('fk_ajustes_usuario', 'ajustes_saldo', 'f'),
		('fk_ajustes_cuenta', 'ajustes_saldo', 'f')
	) AS X(nombre, tabla, tipo)
	UNION ALL
	SELECT
		'vista vw_movimientos_saldo',
		EXISTS (
			SELECT
				1
			FROM pg_views AS VI
			WHERE VI.schemaname = 'public'
				AND VI.viewname = 'vw_movimientos_saldo'
				AND VI.definition ILIKE '%movimientos%'
				AND VI.definition ILIKE '%ajustes_saldo%'
				AND VI.definition ILIKE '%UNION ALL%'
		)
	UNION ALL
	SELECT
		'vista vw_movimientos_periodo',
		EXISTS (
			SELECT
				1
			FROM pg_views AS VI
			WHERE VI.schemaname = 'public'
				AND VI.viewname = 'vw_movimientos_periodo'
				AND VI.definition ILIKE '%vw_movimientos_saldo%'
		)
	UNION ALL
	SELECT
		'vista vw_movimientos_consolidado',
		EXISTS (
			SELECT
				1
			FROM pg_views AS VI
			WHERE VI.schemaname = 'public'
				AND VI.viewname = 'vw_movimientos_consolidado'
				AND VI.definition ILIKE '%vw_movimientos_saldo%'
		)
	UNION ALL
	SELECT
		'recálculo de saldo desde la vista única',
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.prosrc ILIKE '%vw_movimientos_saldo%'
				AND PO.proname IN ('recalcular_saldo_cuenta', 'recalcular_saldos_cuentas')
		)
	UNION ALL
	SELECT
		'función ' || X.proname,
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = X.proname
		)
	FROM (VALUES
		('trg_ajustes_cuenta_activa'),
		('trg_ajustes_fecha_no_futura')
	) AS X(proname)
	UNION ALL
	SELECT
		'función de recálculo de ajustes',
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = 'trg_ajustes_saldo_recalcular'
		) OR EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname IN ('trg_ajustes_saldo_ins', 'trg_ajustes_saldo_upd', 'trg_ajustes_saldo_del')
			HAVING count(*) = 3
		)
	UNION ALL
	SELECT
		'función de cuentas ' || X.proname || ' incluye ajustes_saldo',
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = X.proname
				AND PO.prosrc ILIKE '%ajustes_saldo%'
		)
	FROM (VALUES
		('trg_cuentas_no_borrar_con_movimientos'),
		('trg_cuentas_moneda_inmutable')
	) AS X(proname)
	UNION ALL
	SELECT
		'trigger ' || X.nombre,
		EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			INNER JOIN pg_proc AS PO ON PO.oid = TG.tgfoid
			WHERE TG.tgname = X.nombre
				AND TG.tgrelid = to_regclass(X.tabla)
				AND TG.tgenabled <> 'D'
				AND (
					NOT X.requiere_ajustes
					OR PO.prosrc ILIKE '%ajustes_saldo%'
				)
		)
	FROM (VALUES
		('trg_ajustes_cuenta_activa', 'ajustes_saldo', FALSE),
		('trg_ajustes_fecha_no_futura', 'ajustes_saldo', FALSE),
		('trg_cuentas_no_borrar_con_movimientos', 'cuentas', TRUE),
		('trg_cuentas_moneda_inmutable', 'cuentas', TRUE)
	) AS X(nombre, tabla, requiere_ajustes)
	UNION ALL
	SELECT
		'trigger de recálculo de ajustes',
		EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			WHERE TG.tgname = 'trg_ajustes_saldo_recalcular'
				AND TG.tgrelid = to_regclass('ajustes_saldo')
				AND TG.tgenabled <> 'D'
		) OR EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			WHERE TG.tgrelid = to_regclass('ajustes_saldo')
				AND TG.tgenabled <> 'D'
				AND TG.tgname IN ('trg_ajustes_saldo_ins', 'trg_ajustes_saldo_upd', 'trg_ajustes_saldo_del')
			HAVING count(*) = 3
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'020_fr16_triggers_por_sentencia.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'función recalcular_saldos_cuentas desde la vista única',
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = 'recalcular_saldos_cuentas'
				AND PO.prosrc ILIKE '%vw_movimientos_saldo%'
		)
	UNION ALL
	SELECT
		'función recalcular_saldo_cuenta delega en el lote',
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = 'recalcular_saldo_cuenta'
				AND PO.prosrc ILIKE '%recalcular_saldos_cuentas%'
		)
	UNION ALL
	SELECT
		'función ' || X.proname,
		EXISTS (
			SELECT
				1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = X.proname
		)
	FROM (VALUES
		('trg_movimientos_saldo_ins'),
		('trg_movimientos_saldo_upd'),
		('trg_movimientos_saldo_del'),
		('trg_ajustes_saldo_ins'),
		('trg_ajustes_saldo_upd'),
		('trg_ajustes_saldo_del')
	) AS X(proname)
	UNION ALL
	SELECT
		'trigger ' || X.nombre,
		EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			WHERE TG.tgname = X.nombre
				AND TG.tgrelid = to_regclass(X.tabla)
				AND TG.tgenabled <> 'D'
				AND (TG.tgtype & 1) = 0
		)
	FROM (VALUES
		('trg_movimientos_saldo_ins', 'movimientos'),
		('trg_movimientos_saldo_upd', 'movimientos'),
		('trg_movimientos_saldo_del', 'movimientos'),
		('trg_ajustes_saldo_ins', 'ajustes_saldo'),
		('trg_ajustes_saldo_upd', 'ajustes_saldo'),
		('trg_ajustes_saldo_del', 'ajustes_saldo')
	) AS X(nombre, tabla)
	UNION ALL
	SELECT
		'trigger obsoleto trg_movimientos_saldo eliminado',
		NOT EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			WHERE TG.tgname = 'trg_movimientos_saldo'
				AND TG.tgrelid = to_regclass('movimientos')
		)
	UNION ALL
	SELECT
		'trigger obsoleto trg_ajustes_saldo_recalcular eliminado',
		NOT EXISTS (
			SELECT
				1
			FROM pg_trigger AS TG
			WHERE TG.tgname = 'trg_ajustes_saldo_recalcular'
				AND TG.tgrelid = to_regclass('ajustes_saldo')
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'021_fr15_tarjetas.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'columna cuentas.' || CO.column_name,
		TRUE
	FROM information_schema.columns AS CO
	WHERE CO.table_schema = 'public'
		AND CO.table_name = 'cuentas'
		AND CO.column_name IN ('emisor', 'cuenta_pago_habitual_id')
	UNION ALL
	SELECT
		'tabla ' || TA.table_name,
		TRUE
	FROM information_schema.tables AS TA
	WHERE TA.table_schema = 'public'
		AND TA.table_name IN (
			'tarjetas_calendario',
			'compras_tarjeta',
			'cuotas_tarjeta',
			'suscripciones_tarjeta',
			'cargos_suscripcion_tarjeta',
			'resumenes_tarjeta',
			'pagos_tarjeta',
			'conciliaciones_tarjeta',
			'diferencias_conciliacion_tarjeta'
		)
	UNION ALL
	SELECT
		'función ' || X.proname,
		EXISTS (
			SELECT 1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = X.proname
		)
	FROM (VALUES
		('fn_importe_cuota_tarjeta'),
		('fn_periodo_resumen_tarjeta'),
		('fn_vencimiento_tarjeta'),
		('fn_validar_tarjeta_credito')
	) AS X(proname)
	UNION ALL
	SELECT
		'trigger ' || X.nombre,
		EXISTS (
			SELECT 1
			FROM pg_trigger AS TG
			WHERE TG.tgname = X.nombre
				AND TG.tgrelid = to_regclass(X.tabla)
				AND TG.tgenabled <> 'D'
		)
	FROM (VALUES
		('trg_tarjetas_calendario_validar', 'tarjetas_calendario'),
		('trg_compras_tarjeta_validar', 'compras_tarjeta'),
		('trg_compras_tarjeta_cuotas_completas', 'compras_tarjeta'),
		('trg_cuotas_tarjeta_validar', 'cuotas_tarjeta'),
		('trg_cuotas_tarjeta_estado_movimiento', 'cuotas_tarjeta'),
		('trg_cuotas_tarjeta_borrar', 'cuotas_tarjeta'),
		('trg_cuotas_tarjeta_movimiento_borrado', 'cuotas_tarjeta'),
		('trg_suscripciones_tarjeta_validar', 'suscripciones_tarjeta'),
		('trg_cargos_suscripcion_tarjeta_validar', 'cargos_suscripcion_tarjeta'),
		('trg_cargos_suscripcion_tarjeta_estado_movimiento', 'cargos_suscripcion_tarjeta'),
		('trg_cargos_suscripcion_tarjeta_borrar', 'cargos_suscripcion_tarjeta'),
		('trg_resumenes_tarjeta_validar', 'resumenes_tarjeta'),
		('trg_pagos_tarjeta_validar', 'pagos_tarjeta'),
		('trg_pagos_tarjeta_transferencia', 'pagos_tarjeta'),
		('trg_conciliaciones_tarjeta_validar', 'conciliaciones_tarjeta'),
		('trg_cargos_suscripcion_tarjeta_movimiento_borrado', 'cargos_suscripcion_tarjeta'),
		('trg_tarjetas_calendario_sincronizar', 'tarjetas_calendario'),
		('trg_movimientos_tarjeta_protegido', 'movimientos')
	) AS X(nombre, tabla)
	UNION ALL
	SELECT
		'constraint ' || X.nombre,
		EXISTS (
			SELECT 1
			FROM pg_constraint AS CO
			WHERE CO.conname = X.nombre
				AND CO.conrelid = to_regclass(X.tabla)
				AND CO.contype = X.tipo
		)
	FROM (VALUES
		('ck_compras_usd_pago_unico', 'compras_tarjeta', 'c'),
		('ck_compras_tarjeta_cuotas', 'compras_tarjeta', 'c'),
		('uq_tarjetas_calendario_tarjeta_periodo', 'tarjetas_calendario', 'u'),
		('uq_resumenes_tarjeta_tarjeta_periodo', 'resumenes_tarjeta', 'u'),
		('uq_cuotas_tarjeta_compra_numero', 'cuotas_tarjeta', 'u'),
		('fk_pagos_tarjeta_cuenta_origen', 'pagos_tarjeta', 'f')
	) AS X(nombre, tabla, tipo)
	UNION ALL
	SELECT
		'vista vw_cuotas_por_terminar',
		EXISTS (
			SELECT 1
			FROM pg_views AS VI
			WHERE VI.schemaname = 'public'
				AND VI.viewname = 'vw_cuotas_por_terminar'
				AND VI.definition ILIKE '%cuotas_tarjeta%'
		)
	UNION ALL
	SELECT
		'vista ' || X.nombre,
		to_regclass(X.nombre) IS NOT NULL
	FROM (VALUES ('vw_cargos_tarjeta'), ('vw_deuda_tarjeta')) AS X(nombre)
	UNION ALL
	SELECT
		'CM020 permite ARS/USD en tarjetas de crédito',
		EXISTS (
			SELECT 1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = 'trg_movimientos_moneda_cuenta'
				AND PO.prosrc ILIKE '%Tarjeta de crédito%'
				AND PO.prosrc ILIKE '%ARS%'
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'022_fr15_tarjetas_vistas.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'vista ' || X.nombre,
		EXISTS (
			SELECT 1
			FROM pg_views AS VI
			WHERE VI.schemaname = 'public'
				AND VI.viewname = X.nombre
				AND VI.definition ILIKE X.patron
		)
	FROM (VALUES
		('vw_deuda_tarjeta', '%LATERAL%vw_cargos_tarjeta%'),
		('vw_presupuestos_progreso', '%LATERAL%vw_cargos_tarjeta%'),
		('vw_cuotas_por_terminar', '%count(cu.id)%')
	) AS X(nombre, patron)
	UNION ALL
	SELECT
		'función trg_compras_tarjeta_cuotas_completas con COUNT(CU.id)',
		EXISTS (
			SELECT 1
			FROM pg_proc AS PO
			WHERE PO.pronamespace = 'public'::REGNAMESPACE
				AND PO.proname = 'trg_compras_tarjeta_cuotas_completas'
				AND PO.prosrc ILIKE '%COUNT(CU.id)%'
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'023_fr15_pagos_tarjeta.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'columna pagos_tarjeta.movimiento_origen_id',
		EXISTS (
			SELECT 1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'pagos_tarjeta'
				AND CO.column_name = 'movimiento_origen_id'
		)
	UNION ALL
	SELECT
		'columna pagos_tarjeta.movimiento_tarjeta_id',
		EXISTS (
			SELECT 1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'pagos_tarjeta'
				AND CO.column_name = 'movimiento_tarjeta_id'
		)
	UNION ALL
	SELECT
		'movimientos.tipo varchar(20)',
		EXISTS (
			SELECT 1
			FROM information_schema.columns AS CO
			WHERE CO.table_schema = 'public'
				AND CO.table_name = 'movimientos'
				AND CO.column_name = 'tipo'
				AND CO.character_maximum_length = 20
		)
	UNION ALL
	SELECT
		'restricción ck_mov_categoria_segun_tipo',
		EXISTS (
			SELECT 1
			FROM pg_constraint AS CT
			WHERE CT.conname = 'ck_mov_categoria_segun_tipo'
				AND CT.conrelid = to_regclass('public.movimientos')
		)
	UNION ALL
	SELECT
		'trigger trg_movimientos_pago_tarjeta_protegido',
		EXISTS (
			SELECT 1
			FROM pg_trigger AS TR
			WHERE TR.tgname = 'trg_movimientos_pago_tarjeta_protegido'
				AND TR.tgrelid = to_regclass('public.movimientos')
		)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'024_fr15_conciliaciones_resumen.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'tabla conciliaciones_resumen',
		to_regclass('public.conciliaciones_resumen') IS NOT NULL
	UNION ALL
	SELECT
		'tabla diferencias_conciliacion_resumen',
		to_regclass('public.diferencias_conciliacion_resumen') IS NOT NULL
	UNION ALL
	SELECT
		'índice ix_conciliaciones_resumen_purga',
		to_regclass('public.ix_conciliaciones_resumen_purga') IS NOT NULL
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'025_fr15_notas_credito.sql': `WITH objetos (nombre, existe) AS (
	SELECT
		'tabla notas_credito_tarjeta',
		to_regclass('public.notas_credito_tarjeta') IS NOT NULL
	UNION ALL
	SELECT
		'trigger ' || X.nombre,
		EXISTS (
			SELECT 1
			FROM pg_trigger AS TG
			WHERE TG.tgname = X.nombre
				AND TG.tgenabled <> 'D'
		)
	FROM (VALUES
		('trg_notas_credito_tarjeta_coherencia'),
		('trg_compras_tarjeta_exige_nota'),
		('trg_cuotas_tarjeta_sin_borrado'),
		('trg_movimientos_nota_credito_protegido')
	) AS X(nombre)
)
SELECT
	bool_and(existe) AS aplicada,
	CASE
		WHEN bool_or(existe) THEN array_agg(nombre) FILTER (WHERE NOT existe)
	END AS faltan
FROM objetos`,
	'026_fr15_categoria_nota_credito.sql': `SELECT
	EXISTS (
		SELECT 1
		FROM pg_constraint AS CO
		WHERE CO.conname = 'ck_categorias_clave_sistema'
			AND CO.conrelid = to_regclass('public.categorias')
			AND pg_get_constraintdef(CO.oid) LIKE '%nota_credito%'
	) AND EXISTS (
		SELECT 1
		FROM pg_proc AS PO
		WHERE PO.pronamespace = 'public'::REGNAMESPACE
			AND PO.proname = 'crear_categorias_sistema'
			AND PO.prosrc LIKE '%nota_credito%'
	) AS aplicada`,
};

/** SHA-256 del contenido; CRLF y LF dan el mismo valor (Windows/Linux). */
function checksum(texto) {
  return createHash('sha256')
    .update(texto.replace(/\r\n/g, '\n'))
    .digest('hex');
}

function listarMigraciones(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        ES_MIGRACION.test(e.name) &&
        !ES_VERIFICACION.test(e.name),
    )
    .map((e) => e.name)
    .sort();
}

const leer = (dir, nombre) => readFileSync(join(dir, nombre), 'utf8');

async function asegurarTabla(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    nombre      text PRIMARY KEY,
    aplicada_en timestamptz NOT NULL DEFAULT now(),
    checksum    text NOT NULL
  )`);
}

async function anotar(client, nombre, contenido) {
  await client.query(
    'INSERT INTO schema_migrations (nombre, checksum) VALUES ($1, $2)',
    [nombre, checksum(contenido)],
  );
}

async function migrar(client, { dir, log = console.log }) {
  await asegurarTabla(client);
  await client.query('SELECT pg_advisory_lock($1)', [CLAVE_BLOQUEO]);
  try {
    const archivos = listarMigraciones(dir);
    const { rows } = await client.query(
      'SELECT nombre, checksum FROM schema_migrations',
    );
    const registradas = new Map(rows.map((r) => [r.nombre, r.checksum]));

    // Antes de tocar nada: un archivo ya aplicado no puede haber cambiado.
    for (const nombre of archivos) {
      if (
        registradas.has(nombre) &&
        registradas.get(nombre) !== checksum(leer(dir, nombre))
      ) {
        throw new Error(
          `${nombre} cambió después de aplicarse (checksum distinto). No se aplicó nada. Crea una migración nueva en vez de editarla.`,
        );
      }
    }

    const resultado = { aplicadas: [], registradas: [] };
    for (const nombre of archivos.filter((n) => !registradas.has(n))) {
      const contenido = leer(dir, nombre);
      const detector = DETECTORES[nombre];
      const previo = detector && (await client.query(detector)).rows[0];
      if (previo?.faltan) {
        throw new Error(
          `${nombre} está aplicada a medias y no se registró. Falta: ${previo.faltan.join(', ')}. Volvé a ejecutar el archivo completo o restaurá lo que falta, y repetí npm run db:migrate.`,
        );
      }
      if (previo?.aplicada) {
        await anotar(client, nombre, contenido);
        resultado.registradas.push(nombre);
        log(`Ya estaba aplicada, registrada sin ejecutar: ${nombre}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(contenido);
        await anotar(client, nombre, contenido);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Falló ${nombre}: ${error.message}`);
      }
      resultado.aplicadas.push(nombre);
      log(`Aplicada: ${nombre}`);
    }
    if (!resultado.aplicadas.length && !resultado.registradas.length) {
      log(AL_DIA);
    }
    return resultado;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [CLAVE_BLOQUEO]);
  }
}

/**
 * Estado de la base respecto de los archivos, sin escribir nada: lo usa el
 * arranque de la app. No crea schema_migrations ni aplica migraciones.
 */
async function estado(client, { dir }) {
  const { rows: tabla } = await client.query(
    "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS existe",
  );
  const tablaExiste = tabla[0].existe;
  const { rows } = tablaExiste
    ? await client.query('SELECT nombre, checksum FROM schema_migrations')
    : { rows: [] };
  const registradas = new Map(rows.map((r) => [r.nombre, r.checksum]));
  const archivos = listarMigraciones(dir);
  return {
    tablaExiste,
    pendientes: archivos.filter((n) => !registradas.has(n)),
    modificadas: archivos.filter(
      (n) =>
        registradas.has(n) && registradas.get(n) !== checksum(leer(dir, n)),
    ),
  };
}

/** Lanza un error claro si hay migraciones pendientes o un archivo cambió. */
async function verificar(client, { dir }) {
  const { tablaExiste, pendientes, modificadas } = await estado(client, {
    dir,
  });
  if (modificadas.length) {
    throw new Error(
      `La migración ${modificadas.join(', ')} cambió después de aplicarse (checksum distinto). La app no arranca. Restaura el archivo original y crea una migración nueva.`,
    );
  }
  if (pendientes.length) {
    const n = pendientes.length;
    const hay =
      n === 1 ? 'Hay 1 migración pendiente' : `Hay ${n} migraciones pendientes`;
    const nota = tablaExiste
      ? ''
      : ' Si ya las aplicaste a mano, db:migrate las registra sin volver a correrlas.';
    throw new Error(
      `${hay}: ${pendientes.join(', ')}. Ejecutá npm run db:migrate.${nota}`,
    );
  }
}

/** Anota un archivo como aplicado sin ejecutarlo (base migrada a mano). */
async function registrar(client, { dir, archivo, log = console.log }) {
  if (!listarMigraciones(dir).includes(archivo)) {
    throw new Error(`No existe la migración ${archivo} en ${dir}`);
  }
  await asegurarTabla(client);
  await anotar(client, archivo, leer(dir, archivo));
  log(`Registrada sin ejecutar: ${archivo}`);
}

async function main() {
  require('dotenv').config({
    path: `.env.${process.env.NODE_ENV}.local`,
  });
  const { Client } = require('pg');
  const env = process.env.NODE_ENV;
  if (!env) {
    throw new Error(
      'NODE_ENV no está definido: usa npm run db:migrate (o db:migrate:w en Windows)',
    );
  }
  if (!['development', 'stage', 'test'].includes(env)) {
    throw new Error('Producción requiere confirmación y no usa este script');
  }
  const i = process.argv.indexOf('--registrar');
  const client = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT) || 5432,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_BASEDATOS,
  });
  console.log(
    `Conectando a ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}...`,
  );
  await client.connect();
  try {
    if (i >= 0) {
      await registrar(client, { dir: __dirname, archivo: process.argv[i + 1] });
    } else {
      await migrar(client, { dir: __dirname });
    }
  } finally {
    await client.end();
  }
}

module.exports = {
  migrar,
  registrar,
  estado,
  verificar,
  checksum,
  listarMigraciones,
  AL_DIA,
};

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
