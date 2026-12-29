import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp } from '../support/app';

// Issue #30: preflight de X-Client-Data con HOST_ALLOWED_HEADERS sin esa cabecera, y orígenes.
describe('CORS: preflight de X-Client-Data (issue #30)', () => {
  let app: INestApplication;
  let db: DataSource;
  const entorno = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, {
      FRONT_HOST: 'http://localhost:4200',
      HOST_ALLOWED_HEADERS: 'Content-Type,Authorization',
    });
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

  it('el preflight de x-client-data sigue permitido aunque HOST_ALLOWED_HEADERS no la incluya', async () => {
    const res = await preflight('http://localhost:4200');
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:4200',
    );
    expect(res.headers['access-control-allow-headers'] ?? '').toMatch(
      /x-client-data/i,
    );
  });

  it('un origen permitido recibe Access-Control-Allow-Origin', async () => {
    const res = await preflight('http://localhost:4200');
    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:4200',
    );
  });

  it('un origen no permitido no recibe su propio origen como Access-Control-Allow-Origin', async () => {
    const res = await preflight('http://sitio-no-permitido.test');
    // El origen configurado es fijo: el navegador bloquea porque el valor no coincide con el suyo.
    expect(res.headers['access-control-allow-origin']).not.toBe(
      'http://sitio-no-permitido.test',
    );
  });

  it('la base de datos de la prueba sigue disponible', () => {
    expect(db.isInitialized).toBe(true);
  });
});
