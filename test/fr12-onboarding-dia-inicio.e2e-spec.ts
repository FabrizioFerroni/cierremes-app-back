import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { cliente, crearApp } from './support/app';
import { cifrar } from './support/cifrado';

// FR-12 onboarding (issue #31) + FR-11 AC-11.5, recorrido del primer login (e2e).
// CONTRATO (Tim, pendiente de confirmar por Jensen; implementa Larry):
//   Login pendiente -> POST /perfil/configuracion-inicial con dia_inicio_mes 5 (201)
//   -> el siguiente login ya no marca pendiente -> GET /perfil devuelve diaInicioMes 5.

const CLAVE = 'Clave-Dia-Login-1';

describe('FR-12 onboarding primer login: día de inicio de mes (e2e)', () => {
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

  it('la configuración inicial con día 5 se refleja en el perfil tras el primer login', async () => {
    const { email, cliente: u } = await usuarioVerificado();

    const primer = await iniciarSesion(email).expect(200);
    expect(primer.body.data.configuracionInicialPendiente).toBe(true);

    await u
      .post('/perfil/configuracion-inicial', {
        cuenta: { nombre: 'Caja', saldo: 0, moneda: 'ARS', tipo: 'Efectivo' },
        moneda_base: 'ARS',
        dia_inicio_mes: 5,
      })
      .expect(201);

    const segundo = await iniciarSesion(email).expect(200);
    expect(segundo.body.data.configuracionInicialPendiente).toBe(false);

    const perfil = await u.get('/perfil').expect(200);
    expect(perfil.body.data.diaInicioMes).toBe(5);
  });
});
