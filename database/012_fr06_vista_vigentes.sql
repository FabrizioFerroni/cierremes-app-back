-- =====================================================================
-- 012_fr06_vista_vigentes.sql
-- FR-06 (Ingresos y gastos recurrentes): vista de plantillas vigentes.
-- Migración nueva: 011 quedó tal como se aplicó en las bases existentes.
-- Solo agrega la vista; no modifica tablas ni datos.
-- =====================================================================

-- ---------------------------------------------------------------------------
-- 1. Vista de plantillas vigentes: activas, no borradas, con cuenta y
--    categoría activas (ni borradas ni archivadas). El generador filtra esta
--    vista por rango de fechas y usuario.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_recurrentes_vigentes AS
SELECT
	RE.id,
	RE.usuario_id,
	RE.cuenta_id,
	RE.categoria_id,
	RE.tipo,
	RE.concepto,
	RE.importe,
	RE.frecuencia,
	RE.dia_ejecucion,
	RE.fecha_inicio,
	RE.fecha_fin
FROM recurrentes AS RE
INNER JOIN cuentas AS CU ON CU.id = RE.cuenta_id
INNER JOIN categorias AS CA ON CA.id = RE.categoria_id
WHERE RE.deleted_at IS NULL
	AND RE.estado = 'activa'
	AND CU.deleted_at IS NULL
	AND CU.archivada_en IS NULL
	AND CA.deleted_at IS NULL
	AND CA.archivada_en IS NULL;
