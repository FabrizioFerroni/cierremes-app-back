import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { cifrar } from '../support/cifrado';
import { crearApp, crearPersona } from '../support/app';

describe('UsuarioController (e2e)', () => {
  let app: INestApplication;
  let yo: Awaited<ReturnType<typeof crearPersona>>;
  let otro: Awaited<ReturnType<typeof crearPersona>>;

  beforeAll(async () => {
    const creada = await crearApp();
    app = creada.app;
    yo = await crearPersona(app, creada.db);
    otro = await crearPersona(app, creada.db);
  });
  afterAll(() => app.close());

  it('sin sesión responde 401', () => {
    return request(app.getHttpServer()).get(`/usuarios/${yo.id}`).expect(401);
  });

  it('el alta está cerrada (403)', () => yo.post('/usuarios', {}).expect(403));

  it('el listado está cerrado (403)', () => yo.get('/usuarios').expect(403));

  it('devuelve el usuario propio sin contraseña ni token', async () => {
    const res = await yo.get(`/usuarios/${yo.id}`).expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/hash-secreto|token-secreto/);
  });

  it('el usuario de otra persona responde 404', () =>
    yo.get(`/usuarios/${otro.id}`).expect(404));

  const editar = (id: string) =>
    yo
      .put(`/usuarios/${id}`, {})
      .set('X-Client-Data', cifrar({ nombre: 'Bea' }));

  it('edita el usuario propio con los datos cifrados', () =>
    editar(yo.id).expect(200));

  it('no edita el de otra persona (404)', () => editar(otro.id).expect(404));

  it('no edita con los datos en claro (400)', () =>
    yo.put(`/usuarios/${yo.id}`, { nombre: 'Bea' }).expect(400));

  it('borra el usuario propio', () =>
    yo.delete(`/usuarios/${yo.id}`).expect(200));
});
