-- ============================================================================
-- CierreMes / cierremes-app-back — migración inicial MySQL -> PostgreSQL
-- Alcance: usuarios, cuentas, categorias, movimientos, tokens.
-- Requisitos: FR-01, FR-02, FR-03 (AC-03.1..03.4), FR-12 (AC-12.1,12.2,12.5),
--             FR-19 (solo columna rol; la auditoría de plan no entra acá).
-- PostgreSQL 15+ (funciona en 14). Sin extensiones: gen_random_uuid() es nativo.
-- No hay datos reales: la migración crea el esquema desde cero.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Roles
--    cierremes_migrator: dueño del esquema y de los objetos (DDL).
--    cierremes_app:      usuario de la API en stage/prod (solo DML).
--    En dev puede usarse el superusuario del contenedor; igual conviene correr
--    la app como cierremes_app para detectar permisos faltantes temprano.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cierremes_migrator') THEN
    CREATE ROLE cierremes_migrator LOGIN; -- sin clave: se fija por secreto en cada entorno
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cierremes_app') THEN
    CREATE ROLE cierremes_app LOGIN; -- sin clave: se fija por secreto en cada entorno
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cierremes_app;

-- ---------------------------------------------------------------------------
-- 1. usuarios
--    password  -> password_hash (el contrato JSON no cambia: la entidad
--                 mantiene la propiedad `password` y mapea con name).
--    rol       -> FR-19; default Usuario.
-- ---------------------------------------------------------------------------
CREATE TABLE usuarios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre           varchar(100) NOT NULL,
  apellido         varchar(100) NOT NULL,
  email            varchar(320) NOT NULL,
  password_hash    text         NOT NULL,
  rol              varchar(20)  NOT NULL DEFAULT 'Usuario',
  active           boolean      NOT NULL DEFAULT false,
  avatar           text,
  pais             char(2),
  localizacion     text,
  token            text,
  expiration_token timestamptz,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CONSTRAINT ck_usuarios_nombre   CHECK (btrim(nombre)   <> ''),
  CONSTRAINT ck_usuarios_apellido CHECK (btrim(apellido) <> ''),
  CONSTRAINT ck_usuarios_email    CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  CONSTRAINT ck_usuarios_rol      CHECK (rol IN ('Usuario', 'Administrador')),
  CONSTRAINT ck_usuarios_pais     CHECK (pais IS NULL OR pais ~ '^[A-Z]{2}$')
);

-- Unicidad de email sin distinguir mayúsculas; un usuario dado de baja
-- libera su email. No se normaliza el valor guardado para no perder el
-- formato que eligió la persona.
CREATE UNIQUE INDEX uq_usuarios_email ON usuarios (lower(email))
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_usuarios_token ON usuarios (token)
  WHERE token IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. categorias
--    tipo: varchar + CHECK, no enum nativo. Motivo: el valor expuesto en la
--    API ("Ingreso"/"Egreso") es el contrato con Angular; un CHECK se cambia
--    en una migración normal y evita las limitaciones de ALTER TYPE.
-- ---------------------------------------------------------------------------
CREATE TABLE categorias (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      varchar(80) NOT NULL,
  descripcion text,
  color       varchar(32),
  icono       text,
  tipo        varchar(10) NOT NULL DEFAULT 'Egreso',
  usuario_id  uuid        NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  CONSTRAINT ck_categorias_nombre CHECK (btrim(nombre) <> ''),
  CONSTRAINT ck_categorias_tipo   CHECK (tipo IN ('Ingreso', 'Egreso')),
  -- Destino de las FK compuestas de movimientos (una categoría de otro
  -- usuario o de otro tipo es imposible a nivel de esquema).
  CONSTRAINT uq_categorias_id_tipo_usuario UNIQUE (id, tipo, usuario_id)
);

CREATE UNIQUE INDEX uq_categorias_nombre_usuario
  ON categorias (usuario_id, tipo, lower(nombre))
  WHERE deleted_at IS NULL;
CREATE INDEX ix_categorias_usuario ON categorias (usuario_id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 3. cuentas
--    saldo_inicial: valor con el que nace la cuenta (lo que hoy manda el
--    formulario como `saldo`). Inmutable una vez con movimientos.
--    saldo: caché derivada = saldo_inicial + movimientos pagados.
--    nro_cuenta: solo últimos 4 dígitos (FR-01). El DTO debe recortar antes
--    de insertar; la base rechaza un número completo en vez de guardarlo.
-- ---------------------------------------------------------------------------
CREATE TABLE cuentas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre        varchar(80)  NOT NULL,
  descripcion   text,
  saldo_inicial numeric(18,2) NOT NULL DEFAULT 0,
  saldo         numeric(18,2) NOT NULL DEFAULT 0,
  icono         text,
  moneda        char(3)      NOT NULL,
  tipo          varchar(30)  NOT NULL DEFAULT 'Efectivo',
  nro_cuenta    varchar(4),
  usuario_id    uuid         NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CONSTRAINT ck_cuentas_nombre CHECK (btrim(nombre) <> ''),
  CONSTRAINT ck_cuentas_moneda CHECK (moneda ~ '^[A-Z]{3}$'),
  CONSTRAINT ck_cuentas_tipo   CHECK (tipo IN (
    'Efectivo', 'Cuenta Bancaria', 'Tarjetas', 'Billetera virtual'
  )),
  CONSTRAINT ck_cuentas_nro    CHECK (nro_cuenta IS NULL OR nro_cuenta ~ '^[0-9]{4}$'),
  CONSTRAINT uq_cuentas_id_usuario UNIQUE (id, usuario_id)
);

-- Reemplaza el @Unique(['nombre','nroCuenta']) actual, que no cumple AC-01.1
-- (dos cuentas "Banco" con distinto nro pasaban; dos sin nro también, porque
-- en SQL NULL <> NULL).
CREATE UNIQUE INDEX uq_cuentas_nombre_usuario
  ON cuentas (usuario_id, lower(nombre))
  WHERE deleted_at IS NULL;
CREATE INDEX ix_cuentas_usuario ON cuentas (usuario_id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. movimientos
--    columna `movimiento` -> `importe` (la entidad conserva la propiedad
--    `movimiento` y mapea con name; el JSON de Angular no cambia).
--    estado: smallint 0 = pendiente, 1 = pagado (lo que ya manda Angular).
-- ---------------------------------------------------------------------------
CREATE TABLE movimientos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo         varchar(10)   NOT NULL,
  estado       smallint      NOT NULL DEFAULT 0,
  fecha        date          NOT NULL,
  concepto     text          NOT NULL,
  importe      numeric(18,2) NOT NULL,
  categoria_id uuid          NOT NULL,
  cuenta_id    uuid          NOT NULL,
  usuario_id   uuid          NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  updated_at   timestamptz   NOT NULL DEFAULT now(),
  deleted_at   timestamptz,
  CONSTRAINT ck_mov_tipo    CHECK (tipo IN ('Ingreso', 'Egreso')),
  CONSTRAINT ck_mov_estado  CHECK (estado IN (0, 1)),
  CONSTRAINT ck_mov_concepto CHECK (btrim(concepto) <> ''),
  CONSTRAINT ck_mov_importe CHECK (importe > 0),
  -- Integridad de tenant + tipo de categoría, en el esquema:
  CONSTRAINT fk_mov_categoria FOREIGN KEY (categoria_id, tipo, usuario_id)
    REFERENCES categorias (id, tipo, usuario_id) ON DELETE RESTRICT,
  CONSTRAINT fk_mov_cuenta FOREIGN KEY (cuenta_id, usuario_id)
    REFERENCES cuentas (id, usuario_id) ON DELETE RESTRICT
);

CREATE INDEX ix_mov_usuario_fecha ON movimientos (usuario_id, fecha DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_mov_cuenta ON movimientos (cuenta_id)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_mov_categoria ON movimientos (categoria_id)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_mov_usuario_estado ON movimientos (usuario_id, estado, fecha DESC)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 5. tokens (verificación de email / recuperación)
--    isUsed -> is_used (mapeo en la entidad).
--    Un solo uso se garantiza con UPDATE ... WHERE is_used = false.
-- ---------------------------------------------------------------------------
CREATE TABLE tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token      text        NOT NULL,
  email      varchar(320) NOT NULL,
  is_used    boolean     NOT NULL DEFAULT false,
  token_id   text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz,
  expires_at timestamptz,
  CONSTRAINT ck_tokens_email CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);

CREATE UNIQUE INDEX uq_tokens_token ON tokens (token);
CREATE INDEX ix_tokens_email ON tokens (email);
CREATE INDEX ix_tokens_token_id ON tokens (token_id);

-- ---------------------------------------------------------------------------
-- 6. Saldo derivado: una sola definición en la base
--
--    Regla de esta etapa (sin tarjetas ni cuotas, FR-15 fuera de alcance):
--      saldo = saldo_inicial + SUM(ingreso) - SUM(egreso)
--              sobre movimientos con estado = 1 y deleted_at IS NULL.
--
--    Por qué un trigger y no código del servicio: AC-03.3 exige que cambiar
--    la cuenta de un movimiento mueva el saldo de ambas, y AC-03.4 que borrar
--    y restaurar revierta exacto. Un trigger AFTER cubre insert, update,
--    cambio de cuenta, cambio de estado, cambio de importe, soft delete y
--    restore, sin que cada ruta del servicio tenga que recordarlo.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recalcular_saldo_cuenta(p_cuenta_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  -- Primero se bloquea la cuenta: así el UPDATE siguiente toma una foto nueva y
  -- ve lo que confirmaron las transacciones concurrentes. Sin esto, dos altas
  -- simultáneas se pisan el saldo.
  PERFORM 1 FROM cuentas WHERE id = p_cuenta_id FOR NO KEY UPDATE;

  UPDATE cuentas c
     SET saldo = c.saldo_inicial + COALESCE((
           SELECT SUM(CASE m.tipo
                        WHEN 'Ingreso' THEN m.importe
                        ELSE -m.importe
                      END)
             FROM movimientos m
            WHERE m.cuenta_id = c.id
              AND m.estado = 1
              AND m.deleted_at IS NULL
         ), 0),
         updated_at = now()
   WHERE c.id = p_cuenta_id;
END;
$$;

CREATE OR REPLACE FUNCTION trg_movimientos_saldo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Al cambiar de cuenta se bloquean las dos en orden fijo (evita interbloqueos).
  IF TG_OP = 'UPDATE' AND NEW.cuenta_id IS DISTINCT FROM OLD.cuenta_id THEN
    PERFORM 1 FROM cuentas
      WHERE id IN (OLD.cuenta_id, NEW.cuenta_id)
      ORDER BY id FOR NO KEY UPDATE;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.cuenta_id IS NOT NULL THEN
    PERFORM recalcular_saldo_cuenta(NEW.cuenta_id);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE')
     AND OLD.cuenta_id IS NOT NULL
     AND (NEW.cuenta_id IS NULL OR NEW.cuenta_id IS DISTINCT FROM OLD.cuenta_id) THEN
    PERFORM recalcular_saldo_cuenta(OLD.cuenta_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_movimientos_saldo
AFTER INSERT OR UPDATE OR DELETE ON movimientos
FOR EACH ROW EXECUTE FUNCTION trg_movimientos_saldo();

-- Si se corrige el saldo inicial, el caché se recalcula.
CREATE OR REPLACE FUNCTION trg_cuentas_saldo_inicial()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.saldo_inicial IS DISTINCT FROM OLD.saldo_inicial THEN
    PERFORM recalcular_saldo_cuenta(NEW.id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_cuentas_saldo_inicial
AFTER UPDATE OF saldo_inicial ON cuentas
FOR EACH ROW EXECUTE FUNCTION trg_cuentas_saldo_inicial();

-- ---------------------------------------------------------------------------
-- 7. Permisos de runtime
--    app_runtime no puede DDL. Los permisos por defecto cubren tablas futuras
--    creadas por el migrador.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cierremes_app;
GRANT EXECUTE ON FUNCTION recalcular_saldo_cuenta(uuid) TO cierremes_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cierremes_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cierremes_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cierremes_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO cierremes_app;
-- Si en dev el esquema se crea con otro rol (p. ej. el superusuario del
-- contenedor), cubrir también las tablas futuras de ese rol.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cierremes_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO cierremes_app;

COMMIT;

-- Nota: RLS NO se activa en esta migración. Ver README, decisión 3.
