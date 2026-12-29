import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { crearApp } from '../support/app';

// Issue #66: el servidor rechaza con 403 los orígenes que no están en FRONT_HOST.
// Las peticiones sin Origin (curl, servidor a servidor) no se rechazan por CORS.
describe('CORS: rechazo de orígenes no listados (issue #66)', () => {
  let app: INestApplication;
  const entorno = { ...process.env };

  const LISTADO_1 = 'http://localhost:4200';
  const LISTADO_2 = 'https://app.cierremes.test';
  const NO_LISTADO = 'https://sitio-no-permitido.test';

  beforeAll(async () => {
    Object.assign(process.env, { FRONT_HOST: `${LISTADO_1},${LISTADO_2}` });
    delete process.env.HOST_ALLOWED_HEADERS;
    ({ app } = await crearApp());
  });
  afterAll(async () => {
    await app?.close();
    process.env = { ...entorno };
  });

  const servidor = () => request(app.getHttpServer());

  it('preflight de origen no listado responde 403 sin Access-Control-Allow-Origin', async () => {
    const res = await servidor()
      .options('/auth/iniciarsesion')
      .set('Origin', NO_LISTADO)
      .set('Access-Control-Request-Method', 'POST');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('petición real de origen no listado responde 403 sin Access-Control-Allow-Origin', async () => {
    const res = await servidor()
      .get('/auth/clave-publica')
      .set('Origin', NO_LISTADO);
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each([LISTADO_1, LISTADO_2])(
    'origen listado %s sigue recibiendo su propio origen y no se rechaza',
    async (origen) => {
      const res = await servidor()
        .options('/auth/iniciarsesion')
        .set('Origin', origen)
        .set('Access-Control-Request-Method', 'POST');
      expect([200, 204]).toContain(res.status);
      expect(res.headers['access-control-allow-origin']).toBe(origen);
    },
  );

  it('una petición sin Origin no se rechaza por CORS', async () => {
    const res = await servidor().get('/auth/clave-publica');
    expect(res.status).toBe(200);
  });

  it('una preflight sin Origin no se rechaza por CORS', async () => {
    const res = await servidor()
      .options('/auth/iniciarsesion')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.status).not.toBe(403);
  });
});
