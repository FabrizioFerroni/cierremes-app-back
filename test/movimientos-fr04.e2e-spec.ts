import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearPersona } from './support/app';

// FR-04 (issue #37), nivel HTTP. Pruebas escritas antes del código:
// deben fallar hasta que exista GET /movimientos/mensual.
const RUTA = '/movimientos/mensual';

describe('FR-04 Vista mensual (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it('responde dentro de data con periodo, resumen, movimientos y meta', async () => {
    const p = await crearPersona(app, db, 10000);
    await p
      .post('/movimientos', {
        tipo: 'Ingreso',
        estado: 1,
        fecha: '2026-12-05',
        concepto: 'sueldo',
        movimiento: 800,
        categoria_id: p.ingresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const { body } = await p.get(`${RUTA}?mes=2026-12`).expect(200);

    expect(body.data.periodo).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
    expect(body.data.resumen).toEqual(
      expect.objectContaining({
        ingresosPagados: 800,
        egresosPagados: 0,
        neto: 800,
        pendientes: 0,
        variacionPct: null,
      }),
    );
    expect(body.data.movimientos).toHaveLength(1);
    expect(body.data.meta).toEqual(
      expect.objectContaining({ totalItems: 1, currentPage: 1 }),
    );
  });

  it('sin token responde 401', async () => {
    await request(app.getHttpServer()).get(`${RUTA}?mes=2026-12`).expect(401);
  });

  it('mes con formato inválido responde 400 con el mensaje de formato', async () => {
    const p = await crearPersona(app, db);
    const { body } = await p.get(`${RUTA}?mes=2026-00`).expect(400);
    expect(JSON.stringify(body)).toMatch(/AAAA-MM/);
    expect(JSON.stringify(body)).not.toMatch(/uuid is expected/i);
  });

  it('el total de GET /movimientos/total coincide con el neto del resumen', async () => {
    const p = await crearPersona(app, db, 10000);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-07',
        concepto: 'super',
        movimiento: 130,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const mensual = await p.get(`${RUTA}?mes=2026-12`).expect(200);
    const total = await p.get('/movimientos/total?mes=2026-12').expect(200);

    expect(mensual.body.data.resumen.neto).toBe(-130);
    expect(total.body.data.total).toBe(mensual.body.data.resumen.neto);
  });

  it('el filtro estado llega por HTTP y altera lista y resumen', async () => {
    const p = await crearPersona(app, db, 10000);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 0,
        fecha: '2026-12-08',
        concepto: 'pendiente',
        movimiento: 60,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const { body } = await p.get(`${RUTA}?mes=2026-12&estado=0`).expect(200);

    expect(body.data.movimientos).toHaveLength(1);
    expect(body.data.movimientos[0].concepto).toBe('pendiente');
    expect(body.data.resumen.pendientes).toBe(-60);
    expect(body.data.resumen.egresosPagados).toBe(0);
  });
});
