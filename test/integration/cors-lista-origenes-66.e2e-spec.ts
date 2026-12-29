import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp } from '../support/app';

// Issue #66: preflight con varios orígenes en FRONT_HOST.
describe('CORS: varios orígenes en FRONT_HOST (issue #66)', () => {
  let app: INestApplication;
  let db: DataSource;
  const entorno = { ...process.env };

  const LISTADO_1 = 'http://localhost:4200';
  const LISTADO_2 = 'https://app.cierremes.test';
  const NO_LISTADO = 'https://sitio-no-permitido.test';

  beforeAll(async () => {
    Object.assign(process.env, {
      FRONT_HOST: `${LISTADO_1},${LISTADO_2}`,
    });
    delete process.env.HOST_ALLOWED_HEADERS;
    ({ app, db } = await crearApp());
  });
  afterAll(async () => {
    await app?.close();
    process.env = { ...entorno };
  });

  const preflight = (origen: string) =>
    request(app.getHttpServer())
      .options('/auth/iniciarsesion')
      .set('Origin', origen)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-client-data,content-type');

  it('el primer origen listado recibe su propio origen', async () => {
    const res = await preflight(LISTADO_1);
    expect(res.headers['access-control-allow-origin']).toBe(LISTADO_1);
  });

  it('el segundo origen listado recibe su propio origen', async () => {
    const res = await preflight(LISTADO_2);
    expect(res.headers['access-control-allow-origin']).toBe(LISTADO_2);
  });

  it('un origen no listado no recibe Access-Control-Allow-Origin', async () => {
    const res = await preflight(NO_LISTADO);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('X-Client-Data sigue en las cabeceras permitidas para un origen listado', async () => {
    const res = await preflight(LISTADO_2);
    expect(res.headers['access-control-allow-headers'] ?? '').toMatch(
      /x-client-data/i,
    );
  });

  it('una petición real de un origen listado expone Retry-After', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/clave-publica')
      .set('Origin', LISTADO_2);
    expect(res.headers['access-control-allow-origin']).toBe(LISTADO_2);
    expect(res.headers['access-control-expose-headers'] ?? '').toMatch(
      /Retry-After/i,
    );
  });

  it('la base de datos de la prueba sigue disponible', () => {
    expect(db.isInitialized).toBe(true);
  });
});
