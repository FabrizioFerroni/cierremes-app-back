import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';

describe('Observaciones de la revisión', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it('no se restaura un movimiento en una cuenta borrada', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'x',
        movimiento: 100,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    await p.delete(`/movimientos/${id}`).expect(200);
    // Con movimientos la API no deja borrar la cuenta (AC-01.4): se simula
    // una cuenta borrada antes de la 005 (hoy su trigger lo impide).
    const trigger = 'TRIGGER trg_cuentas_no_borrar_con_movimientos';
    await db.query(`ALTER TABLE cuentas DISABLE ${trigger}`);
    await db.query('UPDATE cuentas SET deleted_at = now() WHERE id = $1', [
      p.cuentaId,
    ]);
    await db.query(`ALTER TABLE cuentas ENABLE ${trigger}`);

    await p.post(`/movimientos/${id}`).expect(404);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  it('un número de cuenta sin dígitos responde 400', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/cuentas', {
        nombre: 'Banco',
        saldo: 0,
        moneda: 'ARS',
        tipo: 'Cuenta Bancaria',
        nro_cuenta: 'sin numero',
      })
      .expect(400);
  });
});
