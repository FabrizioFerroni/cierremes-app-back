import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from './support/app';

// FR-05 (issue #38), nivel HTTP: códigos exactos y forma de la respuesta.
// Pruebas escritas antes del código: deben fallar hasta que exista
// POST /transferencias, DELETE /transferencias/:id y alias_cbu.
const RUTA = '/transferencias';
const FECHA = '2026-03-10';

describe('FR-05 Transferencias (e2e HTTP)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it('AC-05.1: POST /transferencias interna válida responde 201 con el mensaje en data', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);

    const { body } = await p
      .post(RUTA, {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: b.id,
        importe: 300,
        fecha: FECHA,
        estado: 1,
      })
      .expect(201);

    expect(body.data).toBe('Transferencia creada con éxito');
  });

  it('AC-05.1: falta cuenta_destino_id, responde 400 y nombra el campo', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await p
      .post(RUTA, {
        cuenta_origen_id: p.cuentaId,
        importe: 300,
        fecha: FECHA,
        estado: 1,
      })
      .expect(400);

    expect(JSON.stringify(body)).toContain('cuenta_destino_id');
  });

  it('AC-05.3: DELETE /transferencias/:id responde 200', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);
    await p
      .post(RUTA, {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: b.id,
        importe: 300,
        fecha: FECHA,
        estado: 1,
      })
      .expect(201);
    const [{ id }] = await db.query(
      'SELECT transferencia_id AS id FROM movimientos WHERE usuario_id = $1 AND transferencia_id IS NOT NULL LIMIT 1',
      [p.id],
    );

    await p.delete(`${RUTA}/${id}`).expect(200);
  });

  it('AC-05.4: interna a la misma cuenta responde 400', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await p
      .post(RUTA, {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: p.cuentaId,
        importe: 300,
        fecha: FECHA,
        estado: 1,
      })
      .expect(400);

    expect(JSON.stringify(body)).toMatch(/misma cuenta|distint/i);
  });

  it('AC-05.5: externa de egreso con contraparte responde 201', async () => {
    const p = await crearPersona(app, db, 1000);

    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'envío',
        movimiento: 200,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
        contraparte: 'María Gómez',
      })
      .expect(201);
  });

  it('AC-05.5: externa que se envía como Ingreso responde 400', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await p
      .post('/movimientos', {
        tipo: 'Ingreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'envío mal tipado',
        movimiento: 200,
        categoria_id: p.ingresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
        contraparte: 'María Gómez',
      })
      .expect(400);

    expect(JSON.stringify(body)).toMatch(/transferencia_tipo|externa|Egreso/i);
  });

  it('AC-05.6: externa sin contraparte responde 400 y nombra contraparte', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'sin contraparte',
        movimiento: 200,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
      })
      .expect(400);

    expect(JSON.stringify(body)).toContain('contraparte');
  });

  it('AC-05.9: externa con alias_cbu responde 201', async () => {
    const p = await crearPersona(app, db, 1000);

    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'envío con alias',
        movimiento: 200,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
        contraparte: 'María Gómez',
        alias_cbu: 'maria.gomez.alias',
      })
      .expect(201);
  });

  it('AC-05.9: externa sin alias_cbu responde 201', async () => {
    const p = await crearPersona(app, db, 1000);

    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'envío sin alias',
        movimiento: 200,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
        contraparte: 'María Gómez',
      })
      .expect(201);
  });
});
