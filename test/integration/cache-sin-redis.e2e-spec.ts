import { INestApplication } from '@nestjs/common';
import { createServer, Server, Socket } from 'net';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

/** Aquí se usa el cliente de Redis de verdad contra un Redis que no responde. */
describe.each([
  ['apagado', false],
  ['colgado (acepta la conexión y no contesta)', true],
])('Redis %s', (_nombre, colgado) => {
  let app: INestApplication;
  let db: DataSource;
  let server: Server;
  const sockets: Socket[] = [];
  const entorno = { ...process.env };

  beforeAll(async () => {
    server = createServer((socket) => sockets.push(socket));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
    const { port } = server.address() as { port: number };
    if (!colgado) await new Promise((ok) => server.close(ok));
    Object.assign(process.env, {
      TEST_REDIS_REAL: 'true',
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: String(port),
      REDIS_USERNAME: '',
      REDIS_PASSWORD: '',
    });
    ({ app, db } = await crearApp());
  }, 30000);

  afterAll(async () => {
    await app?.close();
    sockets.forEach((s) => s.destroy());
    if (colgado) await new Promise((ok) => server.close(ok));
    process.env = entorno;
  });

  it('la API arranca, lee de PostgreSQL y permite escribir', async () => {
    const a = await crearPersona(app, db);
    const inicio = Date.now();
    await a.get('/cuentas').expect(200);
    await a
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'sin redis',
        movimiento: 100,
        categoria_id: a.egresoId,
        cuenta_id: a.cuentaId,
      })
      .expect(201);
    const cuenta = await a.get(`/cuentas/${a.cuentaId}`).expect(200);
    expect(cuenta.body.data.saldo).toEqual(400);
    const movimientos = await a.get('/movimientos').expect(200);
    expect(movimientos.body.data.movimientos).toHaveLength(1);
    expect(Date.now() - inicio).toBeLessThan(5000);
  });
});
