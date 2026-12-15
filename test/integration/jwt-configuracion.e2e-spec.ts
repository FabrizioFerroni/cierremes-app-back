import { MailService } from '@/core/services/mail.service';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';
import { cifrar } from '../support/cifrado';

const CLAVE = 'Clave-De-Prueba-1234';
const VARIABLES = [
  'JWT_EXPIRES_IN',
  'JWT_REFRESH_EXPIRES_IN',
  'JWT_REGISTER_EXPIRES_IN',
  'JWT_RECOVERY_EXPIRES_IN',
];

const vida = (token: string) => {
  const { exp, iat } = new JwtService().decode(token) as Record<string, number>;
  return exp - iat;
};

/** La cuenta del usuario nuevo se crea después de responder: hay que esperarla. */
async function esperarCuenta(db: DataSource, email: string) {
  for (let intento = 0; intento < 50; intento++) {
    const hay = await db
      .getRepository('CuentaEntity')
      .countBy({ usuario: { email } });
    if (hay) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error('No se creó la cuenta del usuario nuevo');
}

async function emitirTodos(
  app: INestApplication,
  db: DataSource,
  email: string,
) {
  const http = () => request(app.getHttpServer());
  const enviar = (ruta: string, datos: object) =>
    http().post(`/auth/${ruta}`).set('X-Client-Data', cifrar(datos));
  const enlaces: string[] = [];
  const correo = jest
    .spyOn(MailService.prototype, 'sendMail')
    .mockImplementation(async (_cola, cuerpo: any) => {
      enlaces.push(cuerpo.url.split('/').pop());
      return { ok: true } as never;
    });

  const sesion = (
    await enviar('iniciarsesion', { email, password: CLAVE }).expect(200)
  ).body.data;
  const renovada = (
    await enviar('refresh', { token: sesion.refresh_token }).expect(200)
  ).body.data;
  await enviar('registrarse', {
    nombre: 'Nora',
    apellido: 'Nueva',
    email: `nueva-${email}`,
    password: `${CLAVE}!`,
    confirm_password: `${CLAVE}!`,
  }).expect(201);
  await esperarCuenta(db, `nueva-${email}`);
  await enviar('olvide-clave', { email }).expect(200);
  correo.mockRestore();

  return {
    acceso: [vida(sesion.access_token), vida(renovada.access_token)],
    refresco: [vida(sesion.refresh_token), vida(renovada.refresh_token)],
    registro: vida(enlaces[0]),
    recuperacion: vida(enlaces[1]),
  };
}

describe('Vencimientos y secretos JWT', () => {
  const entorno = { ...process.env };
  afterEach(() => {
    process.env = { ...entorno };
  });

  async function medir() {
    const { app, db } = await crearApp();
    const p = await crearPersona(app, db);
    await db
      .getRepository('UsuarioEntity')
      .update(p.id, { password: await bcrypt.hash(CLAVE, 10) });
    try {
      return await emitirTodos(app, db, p.email);
    } finally {
      await app.close();
    }
  }

  it('sin variables usa 10m, 1h, 24h y 1h', async () => {
    VARIABLES.forEach((v) => delete process.env[v]);
    expect(await medir()).toEqual({
      acceso: [600, 600],
      refresco: [3600, 3600],
      registro: 86400,
      recuperacion: 3600,
    });
  });

  it('toma los vencimientos del entorno', async () => {
    Object.assign(process.env, {
      JWT_EXPIRES_IN: '2m',
      JWT_REFRESH_EXPIRES_IN: '2d',
      JWT_REGISTER_EXPIRES_IN: '3h',
      JWT_RECOVERY_EXPIRES_IN: '90s',
    });
    expect(await medir()).toEqual({
      acceso: [120, 120],
      refresco: [172800, 172800],
      registro: 10800,
      recuperacion: 90,
    });
  });

  /** ConfigModule.forRoot es asíncrono: el arranque falla en esa promesa. */
  function arrancar(): Promise<unknown> {
    let configuracion: Promise<unknown>;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { AppModule } = require('@/app.module');
      [configuracion] = Reflect.getMetadata('imports', AppModule);
    });
    return configuracion;
  }

  it.each(['SECRET_JWT', 'SECRET_JWT_REFRESH', 'SECRET_JWT_REGISTER'])(
    'no arranca si falta %s',
    async (nombre) => {
      process.env[nombre] = '';
      await expect(arrancar()).rejects.toThrow(
        new RegExp(`Falta.*${nombre}(?!_)`),
      );
    },
  );

  // Un número sin unidad se leería como milisegundos.
  it.each(['600', 'diez minutos', '0m'])(
    'no arranca con un vencimiento como "%s"',
    async (valor) => {
      process.env.JWT_EXPIRES_IN = valor;
      await expect(arrancar()).rejects.toThrow(/JWT_EXPIRES_IN/);
    },
  );
});
