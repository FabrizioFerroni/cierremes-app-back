import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { crearApp } from '../support/app';

// Seguridad: el backend no debe anunciar su tecnología con X-Powered-By.
describe('respuestas sin X-Powered-By', () => {
  let app: INestApplication;
  const entorno = { ...process.env };

  beforeAll(async () => {
    Object.assign(process.env, { FRONT_HOST: 'http://localhost:4200' });
    ({ app } = await crearApp());
  });
  afterAll(async () => {
    await app?.close();
    process.env = { ...entorno };
  });

  it('una preflight OPTIONS de origen permitido no trae X-Powered-By', async () => {
    const res = await request(app.getHttpServer())
      .options('/auth/iniciarsesion')
      .set('Origin', 'http://localhost:4200')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('una petición GET normal tampoco trae X-Powered-By', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/clave-publica')
      .set('Origin', 'http://localhost:4200');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
