-- ============================================================================
-- Verificación de la migración: AC-03.1..03.4 y AC-12.1
-- Todo corre dentro de una transacción que termina en ROLLBACK: no deja datos.
-- Uso:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 003_verificacion.sql
-- Si algo falla, psql corta con el mensaje del ASSERT.
-- ============================================================================

BEGIN;

-- Fixture: dos usuarios, categorías y cuentas propias de cada uno.
INSERT INTO usuarios (id, nombre, apellido, email, password_hash)
VALUES ('90000000-0000-4000-8000-000000000001', 'Test', 'Uno', 'test1@cierremes.local', 'x'),
       ('90000000-0000-4000-8000-000000000002', 'Test', 'Dos', 'test2@cierremes.local', 'x');

INSERT INTO categorias (id, nombre, tipo, usuario_id) VALUES
  ('91000000-0000-4000-8000-000000000001', 'Egreso test',  'Egreso',  '90000000-0000-4000-8000-000000000001'),
  ('91000000-0000-4000-8000-000000000002', 'Ingreso test', 'Ingreso', '90000000-0000-4000-8000-000000000001');

INSERT INTO cuentas (id, nombre, saldo_inicial, saldo, moneda, tipo, usuario_id) VALUES
  ('92000000-0000-4000-8000-000000000001', 'A', 500.00,  500.00,  'ARS', 'Efectivo', '90000000-0000-4000-8000-000000000001'),
  ('92000000-0000-4000-8000-000000000002', 'B', 1000.00, 1000.00, 'ARS', 'Efectivo', '90000000-0000-4000-8000-000000000001'),
  ('92000000-0000-4000-8000-000000000003', 'C', 1000.00, 1000.00, 'ARS', 'Efectivo', '90000000-0000-4000-8000-000000000001'),
  ('92000000-0000-4000-8000-000000000009', 'Ajena', 0, 0, 'ARS', 'Efectivo', '90000000-0000-4000-8000-000000000002');

-- ---------------------------------------------------------------------------
-- AC-03.1: pagado descuenta; pendiente no.
-- ---------------------------------------------------------------------------
INSERT INTO movimientos (id, tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
VALUES ('93000000-0000-4000-8000-000000000001', 'Egreso', 1, '2026-12-01', 'pagado 100', 100.00,
        '91000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001');

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000001') = 400.00,
    'AC-03.1a: egreso pagado de 100 sobre 500 debe dejar 400';
END $$;

INSERT INTO movimientos (id, tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
VALUES ('93000000-0000-4000-8000-000000000002', 'Egreso', 0, '2026-12-02', 'pendiente 100', 100.00,
        '91000000-0000-4000-8000-000000000001', '92000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001');

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000001') = 400.00,
    'AC-03.1b: un pendiente no debe mover el saldo';
END $$;

-- ---------------------------------------------------------------------------
-- AC-03.2: pendiente -> pagado descuenta una sola vez.
-- ---------------------------------------------------------------------------
UPDATE movimientos SET estado = 1, updated_at = now()
WHERE id = '93000000-0000-4000-8000-000000000002';

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000001') = 300.00,
    'AC-03.2: pasar pendiente a pagado debe descontar 100 una vez';
END $$;

-- ---------------------------------------------------------------------------
-- AC-03.3a: editar importe de 100 a 150 descuenta 50 más.
-- ---------------------------------------------------------------------------
UPDATE movimientos SET importe = 150.00, updated_at = now()
WHERE id = '93000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000001') = 250.00,
    'AC-03.3a: 100 -> 150 debe descontar 50 adicionales';
END $$;

-- ---------------------------------------------------------------------------
-- AC-03.3b: cambiar la cuenta mueve el saldo de ambas.
-- ---------------------------------------------------------------------------
UPDATE movimientos SET cuenta_id = '92000000-0000-4000-8000-000000000002', updated_at = now()
WHERE id = '93000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000001') = 400.00,
    'AC-03.3b: la cuenta origen debe recuperar los 150';
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000002') = 850.00,
    'AC-03.3b: la cuenta destino debe quedar en 850';
END $$;

-- ---------------------------------------------------------------------------
-- AC-03.4: borrar un ingreso pagado revierte; restaurarlo lo vuelve a aplicar.
-- ---------------------------------------------------------------------------
INSERT INTO movimientos (id, tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
VALUES ('93000000-0000-4000-8000-000000000003', 'Ingreso', 1, '2026-12-03', 'ingreso 200', 200.00,
        '91000000-0000-4000-8000-000000000002', '92000000-0000-4000-8000-000000000003', '90000000-0000-4000-8000-000000000001');

UPDATE movimientos SET deleted_at = now()
WHERE id = '93000000-0000-4000-8000-000000000003';

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000003') = 1000.00,
    'AC-03.4a: borrar el ingreso debe volver a 1000';
END $$;

UPDATE movimientos SET deleted_at = NULL
WHERE id = '93000000-0000-4000-8000-000000000003';

DO $$
BEGIN
  ASSERT (SELECT saldo FROM cuentas WHERE id = '92000000-0000-4000-8000-000000000003') = 1200.00,
    'AC-03.4b: restaurar el ingreso debe volver a 1200';
END $$;

-- ---------------------------------------------------------------------------
-- AC-12.1: un movimiento no puede apuntar a la cuenta de otro usuario.
-- Se espera que la FK compuesta rechace el INSERT; si no falla, el ASSERT
-- del bloque no se ejecuta y el script corta con el error de FK.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO movimientos (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
  VALUES ('Egreso', 1, '2026-12-04', 'cruce de tenant', 10.00,
          '91000000-0000-4000-8000-000000000001',
          '92000000-0000-4000-8000-000000000009',
          '90000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'AC-12.1: la base aceptó un movimiento con cuenta de otro usuario';
EXCEPTION
  WHEN foreign_key_violation THEN
    RAISE NOTICE 'AC-12.1 OK: FK compuesta rechazó el cruce de tenant';
END $$;

-- ---------------------------------------------------------------------------
-- Reglas de unicidad y validación
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- email único sin distinguir mayúsculas
  BEGIN
    INSERT INTO usuarios (nombre, apellido, email, password_hash)
    VALUES ('Otro', 'Test', 'TEST1@cierremes.local', 'x');
    RAISE EXCEPTION 'El email duplicado en mayúsculas fue aceptado';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'OK: email único case-insensitive';
  END;

  -- categoría duplicada en el mismo tipo
  BEGIN
    INSERT INTO categorias (nombre, tipo, usuario_id)
    VALUES ('Egreso test', 'Egreso', '90000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'La categoría duplicada fue aceptada';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'OK: categoría única por usuario y tipo';
  END;

  -- misma nombre en otro tipo: permitido
  INSERT INTO categorias (nombre, tipo, usuario_id)
  VALUES ('Egreso test', 'Ingreso', '90000000-0000-4000-8000-000000000001');

  -- importe positivo
  BEGIN
    INSERT INTO movimientos (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
    VALUES ('Egreso', 1, '2026-12-05', 'cero', 0,
            '91000000-0000-4000-8000-000000000001',
            '92000000-0000-4000-8000-000000000001',
            '90000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Se aceptó un importe 0';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'OK: importe > 0';
  END;

  -- nro_cuenta solo 4 dígitos
  BEGIN
    INSERT INTO cuentas (nombre, moneda, tipo, nro_cuenta, usuario_id)
    VALUES ('Cuenta larga', 'ARS', 'Cuenta Bancaria', '123456789',
            '90000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Se aceptó un nro_cuenta de más de 4 dígitos';
  EXCEPTION
    WHEN check_violation OR string_data_right_truncation THEN
      RAISE NOTICE 'OK: nro_cuenta limitado a 4 dígitos';
  END;

  -- categoría de ingreso en un egreso
  BEGIN
    INSERT INTO movimientos (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
    VALUES ('Egreso', 1, '2026-12-06', 'tipo cruzado', 10,
            '91000000-0000-4000-8000-000000000002',
            '92000000-0000-4000-8000-000000000001',
            '90000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'Se aceptó un egreso con categoría de ingreso';
  -- CM009 (008) avisa antes que la FK; las dos rechazan el tipo cruzado.
  EXCEPTION WHEN foreign_key_violation OR SQLSTATE 'CM009' THEN
    RAISE NOTICE 'OK: tipo de categoría coherente con el movimiento';
  END;
END $$;

ROLLBACK;

-- Resultado esperado: solo NOTICE "OK"/"AC ... OK". Cualquier excepción corta
-- el script con el mensaje del ASSERT correspondiente.
