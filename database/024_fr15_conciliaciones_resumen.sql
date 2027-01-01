-- ---------------------------------------------------------------------------
-- 024 - FR-15.4: conciliación del resumen con un archivo (PDF, CSV o XLSX)
--
--   - Un resumen se concilia una sola vez (UNIQUE resumen_id).
--   - La base no guarda el contenido del archivo: solo la ruta en disco, que
--     queda NULL cuando el archivo se purga a las 24 h.
--   - Cada diferencia es una fila de diferencias_conciliacion_resumen.
--
-- Aditiva: no modifica conciliaciones_tarjeta (021).
-- ---------------------------------------------------------------------------
BEGIN;

CREATE TABLE IF NOT EXISTS conciliaciones_resumen (
  id                   uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  usuario_id           uuid        NOT NULL REFERENCES usuarios (id) ON DELETE RESTRICT,
  tarjeta_id           uuid        NOT NULL,
  resumen_id           uuid        NOT NULL,
  formato              varchar(4)  NOT NULL,
  nombre_archivo       text        NOT NULL,
  tamano_bytes         integer     NOT NULL,
  archivo_ruta         text,
  archivo_eliminado_en timestamptz,
  created_at           timestamptz NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_conciliaciones_resumen_resumen
    UNIQUE (resumen_id),
  CONSTRAINT ck_conciliaciones_resumen_formato
    CHECK (formato IN ('pdf', 'csv', 'xlsx')),
  CONSTRAINT ck_conciliaciones_resumen_nombre
    CHECK (BTRIM(nombre_archivo) <> ''),
  CONSTRAINT ck_conciliaciones_resumen_tamano
    CHECK (tamano_bytes > 0 AND tamano_bytes <= 5242880),
  CONSTRAINT ck_conciliaciones_resumen_purga
    CHECK (archivo_eliminado_en IS NULL OR archivo_ruta IS NULL),
  CONSTRAINT fk_conciliaciones_resumen_resumen
    FOREIGN KEY (resumen_id, usuario_id, tarjeta_id)
    REFERENCES resumenes_tarjeta (id, usuario_id, tarjeta_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS ix_conciliaciones_resumen_purga
  ON conciliaciones_resumen (created_at)
  WHERE archivo_ruta IS NOT NULL;

CREATE TABLE IF NOT EXISTS diferencias_conciliacion_resumen (
  id               uuid PRIMARY KEY DEFAULT GEN_RANDOM_UUID(),
  conciliacion_id  uuid        NOT NULL,
  orden            integer     NOT NULL,
  tipo             varchar(24) NOT NULL,
  linea_fecha      date,
  linea_comercio   text,
  linea_monto      numeric(18,2),
  linea_sistema_id uuid,
  monto_resumen    numeric(18,2),
  monto_sistema    numeric(18,2),
  fecha_resumen    date,
  fecha_sistema    date,

  CONSTRAINT uq_diferencias_conciliacion_resumen_orden
    UNIQUE (conciliacion_id, orden),
  CONSTRAINT ck_diferencias_conciliacion_resumen_tipo
    CHECK (tipo IN (
      'faltante_en_sistema', 'faltante_en_resumen',
      'monto_distinto', 'fecha_distinta'
    )),
  CONSTRAINT fk_diferencias_conciliacion_resumen_conciliacion
    FOREIGN KEY (conciliacion_id)
    REFERENCES conciliaciones_resumen (id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON
  conciliaciones_resumen,
  diferencias_conciliacion_resumen
TO cierremes_app;

COMMIT;
