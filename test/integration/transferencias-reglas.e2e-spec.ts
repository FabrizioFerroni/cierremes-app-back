import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

// FR-05: reglas de la 010 vistas desde la API (errores, ajenos, atomicidad).
const FECHA = '2026-03-10';

describe('FR-05 Transferencias: reglas y errores (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const crear = (p: any, origen: string, destino: string, extra = {}) =>
    p.post('/transferencias', {
      cuenta_origen_id: origen,
      cuenta_destino_id: destino,
      importe: 100,
      fecha: FECHA,
      estado: 1,
      ...extra,
    });

  it('crea las categorías de sistema si el usuario no las tenía', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    await crear(p, p.cuentaId, b.id).expect(201);
    const [{ n }] = await db.query(
      "SELECT count(*)::int AS n FROM categorias WHERE usuario_id = $1 AND clave_sistema = 'transferencia_interna'",
      [p.id],
    );
    expect(n).toBe(2);
  });

  it('las dos patas comparten transferencia_id en la base', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    const { body } = await crear(p, p.cuentaId, b.id).expect(201);
    expect(body.data).toBe('Transferencia creada con éxito');
    const [{ id }] = await db.query(
      'SELECT transferencia_id AS id FROM movimientos WHERE usuario_id = $1 AND transferencia_id IS NOT NULL LIMIT 1',
      [p.id],
    );
    const filas = await db.query(
      'SELECT tipo, cuenta_id FROM movimientos WHERE transferencia_id = $1 ORDER BY tipo',
      [id],
    );
    expect(filas).toEqual([
      { tipo: 'Egreso', cuenta_id: p.cuentaId },
      { tipo: 'Ingreso', cuenta_id: b.id },
    ]);
  });

  it('cuenta de destino ajena: 404 y no mueve saldos', async () => {
    const p = await crearPersona(app, db, 1000);
    const otro = await crearPersona(app, db, 50);
    await crear(p, p.cuentaId, otro.cuentaId).expect(404);
    expect(await saldoDe(db, p.cuentaId)).toBe(1000);
    expect(await saldoDe(db, otro.cuentaId)).toBe(50);
  });

  it('monedas distintas: 400', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    await db.query("UPDATE cuentas SET moneda = 'USD' WHERE id = $1", [b.id]);
    const { body } = await crear(p, p.cuentaId, b.id).expect(400);
    expect(JSON.stringify(body)).toMatch(/moneda/i);
  });

  it('borrar una transferencia ajena o ya borrada: 404', async () => {
    const p = await crearPersona(app, db, 1000);
    const otro = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    await crear(p, p.cuentaId, b.id).expect(201);
    const [{ id }] = await db.query(
      'SELECT transferencia_id AS id FROM movimientos WHERE usuario_id = $1 AND transferencia_id IS NOT NULL LIMIT 1',
      [p.id],
    );
    await otro.delete(`/transferencias/${id}`).expect(404);
    await p.delete(`/transferencias/${id}`).expect(200);
    await p.delete(`/transferencias/${id}`).expect(404);
  });

  it('borrar una sola pata por /movimientos da 409 y editarla con otro importe da 400', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    await crear(p, p.cuentaId, b.id).expect(201);
    const [pata] = await db.query(
      "SELECT id FROM movimientos WHERE usuario_id = $1 AND tipo = 'Egreso'",
      [p.id],
    );
    await p.delete(`/movimientos/${pata.id}`).expect(409);
    await p.put(`/movimientos/${pata.id}`, { movimiento: 5 }).expect(400);
    expect(await saldoDe(db, p.cuentaId)).toBe(900);
  });

  it('una interna suelta por /movimientos se rechaza con 400 y mensaje claro', async () => {
    const p = await crearPersona(app, db, 1000);
    const { body } = await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'suelta',
        movimiento: 10,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'interna',
      })
      .expect(400);
    expect(JSON.stringify(body)).not.toMatch(/ck_mov|violates/i);
  });

  it('alias_cbu fuera de una externa se rechaza con 400', async () => {
    const p = await crearPersona(app, db, 1000);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'común con alias',
        movimiento: 10,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        alias_cbu: 'x.y.z',
      })
      .expect(400);
  });

  it('la categoría de sistema no se puede borrar ni renombrar (409)', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 0);
    await crear(p, p.cuentaId, b.id).expect(201);
    const [cat] = await db.query(
      "SELECT id FROM categorias WHERE usuario_id = $1 AND clave_sistema = 'transferencia_interna' LIMIT 1",
      [p.id],
    );
    await p.delete(`/categorias/${cat.id}`).expect(409);
    await p.put(`/categorias/${cat.id}`, { nombre: 'Otra' }).expect(409);
  });
});
