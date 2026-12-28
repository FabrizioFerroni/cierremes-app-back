import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { cliente, crearApp } from './support/app';
import { cifrar } from './support/cifrado';

// FR-12 Onboarding de primera configuración (e2e): recorrido del primer login.
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// El login del usuario verificado sin configurar indica configuracionInicialPendiente = true
// en data. Tras POST /perfil/configuracion-inicial (201), el siguiente login indica false.
// Un segundo POST responde 409.

const CLAVE = 'Clave-Primer-Login-1';

describe('FR-12 Onboarding primer login (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const usuarioVerificado = async () => {
    const email = `${randomUUID()}@test.local`;
    await db.getRepository('UsuarioEntity').save({
      nombre: 'Primera',
      apellido: 'Vez',
      email,
      password: await hashPassword(CLAVE),
      token: `token-secreto-${randomUUID()}`,
      active: true,
    });
    const usuario = await db
      .getRepository('UsuarioEntity')
      .findOne({ where: { email } });
    return { email, cliente: cliente(app, usuario.id, email) };
  };

  const iniciarSesion = (email: string) =>
    request(app.getHttpServer())
      .post('/auth/iniciarsesion')
      .set('X-Client-Data', cifrar({ email, password: CLAVE }));

  it('el primer login indica configuración pendiente', async () => {
    const { email } = await usuarioVerificado();

    const res = await iniciarSesion(email).expect(200);

    expect(res.body.data.configuracionInicialPendiente).toBe(true);
  });

  it('tras configurar, el siguiente login ya no marca pendiente', async () => {
    const { email, cliente: u } = await usuarioVerificado();

    await u
      .post('/perfil/configuracion-inicial', {
        cuenta: { nombre: 'Caja', saldo: 0, moneda: 'ARS', tipo: 'Efectivo' },
        moneda_base: 'ARS',
      })
      .expect(201);

    const res = await iniciarSesion(email).expect(200);

    expect(res.body.data.configuracionInicialPendiente).toBe(false);
  });

  it('repetir la configuración responde 409', async () => {
    const { cliente: u } = await usuarioVerificado();
    const cuerpo = {
      cuenta: { nombre: 'Caja', saldo: 0, moneda: 'ARS', tipo: 'Efectivo' },
      moneda_base: 'ARS',
    };
    await u.post('/perfil/configuracion-inicial', cuerpo).expect(201);

    await u.post('/perfil/configuracion-inicial', cuerpo).expect(409);
  });
});
