-- ============================================================================
-- Seeds de desarrollo para CierreMes (PostgreSQL)
-- Idempotente: ids fijos + ON CONFLICT DO NOTHING. Se puede correr N veces.
-- NO ejecutar en producción. Se aplica con `npm run db:seeds`.
-- Formato: email local @cierremes.local, sin envío real de correo.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Usuarios
--   La clave de ambos se toma de SEED_PASSWORD al sembrar (ver seed.js);
--   el repositorio no guarda ni la clave ni su hash.
-- ---------------------------------------------------------------------------
INSERT INTO usuarios
  (id, nombre, apellido, email, password_hash, rol, active, pais, localizacion,
   configuracion_inicial_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Fabrizio', 'Ferroni',
   'fabrizio@cierremes.local',
   current_setting('cierremes.seed_password_hash'),
   'Administrador', true, 'AR', 'es-AR', now()),
  ('22222222-2222-2222-2222-222222222222', 'Demo', 'Usuario',
   'demo@cierremes.local',
   current_setting('cierremes.seed_password_hash'),
   'Usuario', true, 'AR', 'es-AR', now())
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Categorías por defecto (FR-02): 10 por usuario, 2 de ingreso y 8 de egreso.
-- ---------------------------------------------------------------------------
INSERT INTO categorias (id, nombre, tipo, color, icono, usuario_id) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Sueldo',            'Ingreso', '#22c55e', 'pi-wallet',     '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000002', 'Otros ingresos',    'Ingreso', '#86efac', 'pi-plus-circle','11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000003', 'Alquiler',          'Egreso',  '#ef4444', 'pi-home',       '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000004', 'Supermercado',      'Egreso',  '#f97316', 'pi-shopping-cart','11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000005', 'Transporte',        'Egreso',  '#0ea5e9', 'pi-car',        '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000006', 'Servicios',         'Egreso',  '#8b5cf6', 'pi-bolt',       '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000007', 'Ocio',              'Egreso',  '#ec4899', 'pi-star',       '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000008', 'Salud',             'Egreso',  '#14b8a6', 'pi-heart',      '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-000000000009', 'Educación',         'Egreso',  '#6366f1', 'pi-book',       '11111111-1111-1111-1111-111111111111'),
  ('10000000-0000-4000-8000-00000000000a', 'Otros gastos',      'Egreso',  '#64748b', 'pi-ellipsis-h', '11111111-1111-1111-1111-111111111111'),
  ('20000000-0000-4000-8000-000000000001', 'Sueldo',            'Ingreso', '#22c55e', 'pi-wallet',     '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000002', 'Otros ingresos',    'Ingreso', '#86efac', 'pi-plus-circle','22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000003', 'Alquiler',          'Egreso',  '#ef4444', 'pi-home',       '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000004', 'Supermercado',      'Egreso',  '#f97316', 'pi-shopping-cart','22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000005', 'Transporte',        'Egreso',  '#0ea5e9', 'pi-car',        '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000006', 'Servicios',         'Egreso',  '#8b5cf6', 'pi-bolt',       '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000007', 'Ocio',              'Egreso',  '#ec4899', 'pi-star',       '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000008', 'Salud',             'Egreso',  '#14b8a6', 'pi-heart',      '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-000000000009', 'Educación',         'Egreso',  '#6366f1', 'pi-book',       '22222222-2222-2222-2222-222222222222'),
  ('20000000-0000-4000-8000-00000000000a', 'Otros gastos',      'Egreso',  '#64748b', 'pi-ellipsis-h', '22222222-2222-2222-2222-222222222222')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Cuentas: 3 activas por usuario (tope del Plan Gratis).
--   saldo_inicial = lo que el formulario manda hoy como `saldo`.
--   saldo arranca igual y el trigger lo corrige al insertar movimientos.
--   nro_cuenta: solo últimos 4 dígitos.
-- ---------------------------------------------------------------------------
INSERT INTO cuentas
  (id, nombre, descripcion, saldo_inicial, saldo, moneda, tipo, nro_cuenta, usuario_id)
VALUES
  ('a0000000-0000-4000-8000-000000000001', 'Efectivo',        'Billetera de uso diario', 50000.00,  50000.00, 'ARS', 'Efectivo',          NULL,   '11111111-1111-1111-1111-111111111111'),
  ('a0000000-0000-4000-8000-000000000002', 'Cuenta bancaria', 'Sueldo y gastos fijos',   300000.00, 300000.00,'ARS', 'Cuenta Bancaria',   '4321', '11111111-1111-1111-1111-111111111111'),
  ('a0000000-0000-4000-8000-000000000003', 'Billetera virtual','Transferencias y QR',    30000.00,  30000.00, 'ARS', 'Billetera virtual', NULL,   '11111111-1111-1111-1111-111111111111'),
  ('b0000000-0000-4000-8000-000000000001', 'Efectivo demo',    NULL,                      20000.00,  20000.00, 'ARS', 'Efectivo',          NULL,   '22222222-2222-2222-2222-222222222222'),
  ('b0000000-0000-4000-8000-000000000002', 'Banco demo',       NULL,                      100000.00, 100000.00,'ARS', 'Cuenta Bancaria',   '9876', '22222222-2222-2222-2222-222222222222'),
  ('b0000000-0000-4000-8000-000000000003', 'Billetera demo',   NULL,                      0.00,      0.00,     'ARS', 'Billetera virtual', NULL,   '22222222-2222-2222-2222-222222222222')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Movimientos de muestra.
--   El primer usuario queda con:
--     Efectivo:       50000 - 52350,75 = -2350,75 (gasto pagado > inicial,
--                     válido para ver un saldo negativo real)
--     Banco:         300000 + 850000 - 280000 = 870000
--     Billetera:      30000 - 15000 = 15000
--   Ocio 20000 queda PENDIENTE (estado 0) y no afecta saldo (AC-03.1/03.6).
-- ---------------------------------------------------------------------------
INSERT INTO movimientos
  (id, tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
VALUES
  ('c0000000-0000-4000-8000-000000000001', 'Ingreso', 1, '2026-12-01', 'Sueldo diciembre',        850000.00, '10000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('c0000000-0000-4000-8000-000000000002', 'Egreso',  1, '2026-12-02', 'Alquiler diciembre',      280000.00, '10000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('c0000000-0000-4000-8000-000000000003', 'Egreso',  1, '2026-12-05', 'Supermercado semanal',     52350.75, '10000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c0000000-0000-4000-8000-000000000004', 'Egreso',  0, '2026-12-20', 'Gimnasio (pendiente)',     20000.00, '10000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c0000000-0000-4000-8000-000000000005', 'Egreso',  1, '2026-12-07', 'SUBE / transporte',        15000.00, '10000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000003', '11111111-1111-1111-1111-111111111111'),
  ('c0000000-0000-4000-8000-000000000006', 'Ingreso', 1, '2026-12-01', 'Sueldo demo',             400000.00, '20000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '22222222-2222-2222-2222-222222222222'),
  ('c0000000-0000-4000-8000-000000000007', 'Egreso',  1, '2026-12-03', 'Supermercado demo',        32500.00, '20000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', '22222222-2222-2222-2222-222222222222')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Token de verificación pendiente para el usuario demo (flujo de email).
-- El token es de prueba y no se envía por correo.
-- ---------------------------------------------------------------------------
INSERT INTO tokens (id, token, email, is_used, token_id, expires_at)
VALUES
  ('d0000000-0000-4000-8000-000000000001',
   'dev-verificacion-11111111', 'fabrizio@cierremes.local', false,
   '11111111-1111-1111-1111-111111111111', now() + interval '7 days')
ON CONFLICT (id) DO NOTHING;

COMMIT;
