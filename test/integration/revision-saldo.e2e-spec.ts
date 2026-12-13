import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';

// Invariante FR-03: el saldo en caché == saldo_inicial + pagados vivos.
// Se calcula desde la base, no con cifras fijas.
const recalculado = async (db: DataSource, cuentaId: string) => {
  const [fila] = await db.query(
    `SELECT c.saldo_inicial + COALESCE((
        SELECT SUM(CASE m.tipo WHEN 'Ingreso' THEN m.importe ELSE -m.importe END)
          FROM movimientos m
         WHERE m.cuenta_id = c.id AND m.estado = 1 AND m.deleted_at IS NULL
     ), 0) AS esperado
       FROM cuentas c WHERE c.id = $1`,
    [cuentaId],
  );
  return Number(fila.esperado);
};

describe('Revisión Larry: saldo bajo operaciones mezcladas (FR-03)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const mov = (p: any, extra: object = {}) => ({
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto: 'compra',
    movimiento: 10,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    ...extra,
  });

  it('altas, ediciones y bajas simultáneas dejan el saldo igual al recálculo', async () => {
    const p = await crearPersona(app, db, 1000);
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        p
          .post('/movimientos', mov(p, { movimiento: 10 + i, estado: i % 2 }))
          .expect(201),
      ),
    );
    const filas = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at',
      [p.id],
    );
    await Promise.all([
      p.put(`/movimientos/${filas[0].id}`, { movimiento: 77, estado: 1 }),
      p.put(`/movimientos/${filas[1].id}`, { estado: 1 }),
      p.delete(`/movimientos/${filas[2].id}`),
      p.delete(`/movimientos/${filas[3].id}`),
      p.put(`/movimientos/${filas[4].id}`, { movimiento: 5 }),
    ]);
    expect(await saldoDe(db, p.cuentaId)).toBe(
      await recalculado(db, p.cuentaId),
    );
  });

  it('mover movimientos entre dos cuentas en paralelo mantiene ambos saldos', async () => {
    const p = await crearPersona(app, db, 1000);
    await p
      .post('/cuentas', {
        nombre: 'Ahorro paralelo',
        saldo: 0,
        moneda: 'ARS',
        tipo: 'Cuenta Bancaria',
      })
      .expect(201);
    const [{ id: otraId }] = await db.query(
      "SELECT id FROM cuentas WHERE nombre = 'Ahorro paralelo' AND usuario_id = $1",
      [p.id],
    );
    const filas = [];
    for (let i = 0; i < 4; i++) {
      await p.post('/movimientos', mov(p, { movimiento: 20 })).expect(201);
    }
    const rows = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at',
      [p.id],
    );
    filas.push(...rows);
    await Promise.all(
      filas.map((f: any) =>
        p.put(`/movimientos/${f.id}`, { cuenta_id: otraId }),
      ),
    );
    expect(await saldoDe(db, p.cuentaId)).toBe(
      await recalculado(db, p.cuentaId),
    );
    expect(await saldoDe(db, otraId)).toBe(await recalculado(db, otraId));
  });

  it('restaurar un movimiento tras borrar y volver a borrar mantiene el recálculo', async () => {
    const p = await crearPersona(app, db, 1000);
    await p.post('/movimientos', mov(p, { movimiento: 50 })).expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    await p.delete(`/movimientos/${id}`).expect(200);
    await Promise.all([
      p.post(`/movimientos/${id}`),
      p.post(`/movimientos/${id}`),
      p.delete(`/movimientos/${id}`),
    ]);
    expect(await saldoDe(db, p.cuentaId)).toBe(
      await recalculado(db, p.cuentaId),
    );
  });
});
