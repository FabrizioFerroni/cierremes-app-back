import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, sql } from '../support/app';

describe('Carrera entre borrar la cuenta y cargar movimientos (005)', () => {
  let app: INestApplication;
  let db: DataSource;
  let otra: Client;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
    otra = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await otra.connect();
  });
  afterAll(async () => {
    await otra.end();
    await app.close();
  });

  /** Espera a que la petición quede bloqueada detrás de la otra transacción. */
  const hastaQueEspere = async () => {
    for (let i = 0; i < 200; i++) {
      const filas = await db.query(
        `SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (filas.length) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('La petición nunca esperó el bloqueo');
  };

  it('la 005 es idempotente', async () => {
    await db.query(sql('005_cuentas_borrado_carrera.sql'));
  });

  it('borrar mientras otra transacción carga un movimiento responde 409 (CM002)', async () => {
    const p = await crearPersona(app, db);
    await otra.query('BEGIN');
    await otra.query(
      `INSERT INTO movimientos
         (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
       VALUES ('Egreso', 1, '2026-12-01', 'compra', 100, $1, $2, $3)`,
      [p.egresoId, p.cuentaId, p.id],
    );
    const borrado = p.delete(`/cuentas/${p.cuentaId}`).then((r) => r);
    await hastaQueEspere();
    await otra.query('COMMIT');

    const res = await borrado;
    expect(res.status).toBe(409);
    expect(res.body.message.message).toMatch(
      /No se puede eliminar una cuenta con movimientos/,
    );
    const [fila] = await db.query(
      'SELECT deleted_at FROM cuentas WHERE id = $1',
      [p.cuentaId],
    );
    expect(fila.deleted_at).toBeNull();
  });

  it('cargar un movimiento mientras otra transacción borra la cuenta responde 409 (CM001)', async () => {
    const p = await crearPersona(app, db);
    await otra.query('BEGIN');
    await otra.query('UPDATE cuentas SET deleted_at = now() WHERE id = $1', [
      p.cuentaId,
    ]);
    const alta = p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'compra',
        movimiento: 100,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .then((r) => r);
    await hastaQueEspere();
    await otra.query('COMMIT');

    const res = await alta;
    expect(res.status).toBe(409);
    expect(res.body.message.message).toMatch(/La cuenta está eliminada/);
    const filas = await db.query(
      'SELECT 1 FROM movimientos WHERE cuenta_id = $1',
      [p.cuentaId],
    );
    expect(filas).toHaveLength(0);
  });

  it('mover un movimiento a una cuenta que se está borrando responde 409 (CM001)', async () => {
    const p = await crearPersona(app, db);
    const destino = await crearCuenta(db, p.id, 500);
    const datos = {
      tipo: 'Egreso',
      estado: 1,
      fecha: '2026-12-01',
      concepto: 'compra',
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: p.cuentaId,
    };
    await p.post('/movimientos', datos).expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    await otra.query('BEGIN');
    await otra.query('UPDATE cuentas SET deleted_at = now() WHERE id = $1', [
      destino.id,
    ]);
    const cambio = p
      .put(`/movimientos/${id}`, { ...datos, cuenta_id: destino.id })
      .then((r) => r);
    await hastaQueEspere();
    await otra.query('COMMIT');

    const res = await cambio;
    expect(res.status).toBe(409);
    expect(res.body.message.message).toMatch(/La cuenta está eliminada/);
    const [fila] = await db.query(
      'SELECT cuenta_id FROM movimientos WHERE id = $1',
      [id],
    );
    expect(fila.cuenta_id).toBe(p.cuentaId);
  });
});
