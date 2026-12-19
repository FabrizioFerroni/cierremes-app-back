import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { CuentaErrorMensaje } from '@/api/cuentas/messages/cuenta.message';
import { crearApp, crearCuenta, crearPersona, sql } from '../support/app';

describe('Carrera entre borrar la cuenta y cargar movimientos (005)', () => {
  let app: INestApplication;
  let db: DataSource;
  let otra: Client;
  let usuarios: string[] = [];

  const SIN_DESTINO =
    'La cuenta está eliminada: no se pueden crear ni mover movimientos a ella';

  const persona = async () => {
    const p = await crearPersona(app, db);
    usuarios.push(p.id);
    return p;
  };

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
  // Suelta la transacción aunque el test falle y borra lo que creó.
  afterEach(async () => {
    await otra.query('ROLLBACK');
    for (const tabla of ['movimientos', 'cuentas', 'categorias']) {
      await db.query(`DELETE FROM ${tabla} WHERE usuario_id = ANY($1)`, [
        usuarios,
      ]);
    }
    await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [usuarios]);
    const [{ quedan }] = await db.query(
      'SELECT count(*)::int AS quedan FROM usuarios WHERE id = ANY($1)',
      [usuarios],
    );
    expect(quedan).toBe(0);
    usuarios = [];
  });
  afterAll(async () => {
    await otra.end();
    await app.close();
  });

  /** Pausa controlada: sigue cuando algo queda bloqueado por `otra`. */
  const hastaQueEspere = async () => {
    const [{ pid }] = (await otra.query('SELECT pg_backend_pid() AS pid')).rows;
    for (let i = 0; i < 400; i++) {
      const filas = await db.query(
        `SELECT 1 FROM pg_stat_activity
          WHERE $1 = ANY(pg_blocking_pids(pid))`,
        [pid],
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
    const p = await persona();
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
    expect(res.body.message.message).toBe(
      CuentaErrorMensaje.ACCOUNT_HAS_MOVEMENTS,
    );
    const [fila] = await db.query(
      'SELECT deleted_at FROM cuentas WHERE id = $1',
      [p.cuentaId],
    );
    expect(fila.deleted_at).toBeNull();
  });

  it('cargar un movimiento mientras otra transacción borra la cuenta responde 409 (CM001)', async () => {
    const p = await persona();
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
    expect(res.body.message.message).toBe(SIN_DESTINO);
    const filas = await db.query(
      'SELECT 1 FROM movimientos WHERE cuenta_id = $1',
      [p.cuentaId],
    );
    expect(filas).toHaveLength(0);
  });

  it('mover un movimiento a una cuenta que se está borrando responde 409 (CM001)', async () => {
    const p = await persona();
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
    expect(res.body.message.message).toBe(SIN_DESTINO);
    const [fila] = await db.query(
      'SELECT cuenta_id FROM movimientos WHERE id = $1',
      [id],
    );
    expect(fila.cuenta_id).toBe(p.cuentaId);
  });
});
