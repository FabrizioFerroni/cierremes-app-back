import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { setupSwagger } from '@/config/swagger/config.swagger.app';

@Controller('estado')
class EstadoDePrueba {
  @Get()
  ver() {
    return { ruta: 'estado' };
  }

  @Post()
  crear() {
    return { ruta: 'alta' };
  }
}

describe('Rutas en producción', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [EstadoDePrueba],
    }).compile();
    app = modulo.createNestApplication();
    setupSwagger(app, 'production'); // mismo orden que main.ts
    await app.init();
  });
  afterAll(() => app.close());

  const http = () => request(app.getHttpServer());

  it('la raíz responde el saludo', async () => {
    const res = await http().get('/').expect(200);
    expect(res.body.mensaje).toContain('Bienvenido');
  });

  it('el saludo no tapa las demás rutas', async () => {
    expect((await http().get('/estado')).body).toEqual({ ruta: 'estado' });
    expect((await http().post('/estado')).body).toEqual({ ruta: 'alta' });
    await http().get('/no-existe').expect(404);
  });
});
