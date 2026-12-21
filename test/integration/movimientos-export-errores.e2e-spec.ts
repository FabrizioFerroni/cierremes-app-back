import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearPersona } from '../support/app';

// FR-03: errores del export CSV y del total mensual.
describe('FR-03 export y total: errores (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it.each([
    ['desde con formato inválido', '?desde=01/11/2026'],
    ['hasta con formato inválido', '?hasta=ayer'],
    ['fecha inexistente', '?desde=2026-02-30'],
    ['desde posterior a hasta', '?desde=2026-12-01&hasta=2026-11-01'],
  ])('export: %s responde 400', async (_nombre, consulta) => {
    const p = await crearPersona(app, db);
    await p.get(`/movimientos/export${consulta}`).expect(400);
  });

  it.each([
    ['sin mes', ''],
    ['mes 13', '?mes=2026-13'],
    ['mes con formato inválido', '?mes=noviembre'],
    ['mes con día', '?mes=2026-11-01'],
  ])('total: %s responde 400', async (_nombre, consulta) => {
    const p = await crearPersona(app, db);
    await p.get(`/movimientos/total${consulta}`).expect(400);
  });

  it('export y total sin sesión responden 401', async () => {
    await request(app.getHttpServer()).get('/movimientos/export').expect(401);
    await request(app.getHttpServer())
      .get('/movimientos/total?mes=2026-11')
      .expect(401);
  });
});
