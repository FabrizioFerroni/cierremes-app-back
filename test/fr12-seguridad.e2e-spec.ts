import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { MailService } from '@/core/services/mail.service';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { AuthMessagesError } from '@/auth/errors/error-messages';
import { crearApp, crearPersona } from './support/app';
import { cifrar } from './support/cifrado';

// FR-12 Seguridad y privacidad: API HTTP (e2e) de los recorridos de login y recuperación.
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// AC-12.3: 4 fallos -> 400 (credenciales). El 5.º fallo -> 423 Locked, mensaje con
//          "temporal" y header Retry-After (segundos > 0). Mientras dura el bloqueo, la
//          clave correcta sigue en 423. El bloqueo es por usuario: otro usuario entra igual.
// AC-12.4: un token de recuperación usado da 400 y no sirve de nuevo; la clave nueva entra
//          y la anterior deja de entrar.
// El correo se simula con un spy de MailService (no hay servicio de correo en tests).

const CLAVE_ORIGINAL = 'Clave-Original-1';
const CLAVE_NUEVA = 'Clave-Nueva-2';
const CLAVE_MALA = 'Clave-Mala-9';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

describe('FR-12 Seguridad y privacidad (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let correos: jest.SpyInstance;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());

  beforeEach(() => {
    correos = jest
      .spyOn(MailService.prototype, 'sendMail')
      .mockResolvedValue({ ok: true, message: 'ok' } as never);
  });
  afterEach(() => correos.mockRestore());

  const personaConClave = async (clave: string): Promise<Persona> => {
    const p = await crearPersona(app, db);
    await db
      .getRepository('UsuarioEntity')
      .update(p.id, { password: await hashPassword(clave) });
    return p;
  };

  // Las rutas de auth van cifradas (FR-20): el cuerpo viaja en X-Client-Data.
  const login = (email: string, password: string) =>
    request(app.getHttpServer())
      .post('/auth/iniciarsesion')
      .set('X-Client-Data', cifrar({ email, password }));

  describe('AC-12.3: bloqueo temporal tras 5 intentos fallidos', () => {
    it('el 5.º fallo responde 423 con mensaje temporal y Retry-After', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);

      for (let i = 0; i < 4; i++) {
        const res = await login(p.email, CLAVE_MALA).expect(400);
        expect(JSON.stringify(res.body)).toContain(
          AuthMessagesError.PASSWORD_OR_EMAIL_INVALID,
        );
      }

      const quinto = await login(p.email, CLAVE_MALA).expect(423);
      expect(JSON.stringify(quinto.body)).toMatch(/temporal/i);
      expect(Number(quinto.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('mientras dura el bloqueo, la clave correcta también responde 423', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      for (let i = 0; i < 5; i++) await login(p.email, CLAVE_MALA);

      const res = await login(p.email, CLAVE_ORIGINAL).expect(423);

      expect(JSON.stringify(res.body)).toMatch(/temporal/i);
    });

    it('el bloqueo no es permanente: la cuenta sigue activa en la base', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      for (let i = 0; i < 5; i++) await login(p.email, CLAVE_MALA);

      const usuario = await db
        .getRepository('UsuarioEntity')
        .findOne({ where: { id: p.id } });
      expect(usuario.active).toBe(true);
    });

    it('el 423 expone Retry-After a otros orígenes (CORS) y el preflight responde 204', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      for (let i = 0; i < 4; i++) await login(p.email, CLAVE_MALA);

      const res = await login(p.email, CLAVE_MALA)
        .set('Origin', 'http://localhost:4200')
        .expect(423);
      const preflight = await request(app.getHttpServer())
        .options('/auth/iniciarsesion')
        .set('Origin', 'http://localhost:4200')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'x-client-data,content-type');

      expect(res.headers['access-control-expose-headers']).toContain(
        'Retry-After',
      );
      expect(preflight.status).toBe(204);
    });

    it('el bloqueo es por usuario: otro usuario puede entrar con su clave', async () => {
      const bloqueado = await personaConClave(CLAVE_ORIGINAL);
      const otro = await personaConClave(CLAVE_ORIGINAL);
      for (let i = 0; i < 5; i++) await login(bloqueado.email, CLAVE_MALA);

      const res = await login(otro.email, CLAVE_ORIGINAL).expect(200);

      expect(res.body).toBeDefined();
    });
  });

  describe('AC-12.4: token de recuperación de un solo uso', () => {
    const recuperar = async (email: string) => {
      await request(app.getHttpServer())
        .post('/auth/olvide-clave')
        .set('X-Client-Data', cifrar({ email }))
        .expect((r) => expect([200, 201]).toContain(r.status));
      const ultimo = correos.mock.calls[correos.mock.calls.length - 1][1] as {
        url: string;
      };
      const token = ultimo.url.split('/cambiar-clave/')[1];
      expect(token).toBeTruthy();
      return token;
    };

    const cambiarClave = (token: string, email: string, clave: string) =>
      request(app.getHttpServer())
        .post(`/auth/cambiar-clave/${token}`)
        .set(
          'X-Client-Data',
          cifrar({ email, token, password: clave, confirm_password: clave }),
        );

    it('el primer uso cambia la clave y el segundo uso del mismo token responde 400', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      const token = await recuperar(p.email);

      await cambiarClave(token, p.email, CLAVE_NUEVA).expect(200);
      const reuso = await cambiarClave(
        token,
        p.email,
        'Clave-Tercera-3',
      ).expect(400);

      expect(JSON.stringify(reuso.body)).toContain(
        AuthMessagesError.USER_TOKEN_USED,
      );
    });

    it('después del cambio, la clave nueva entra y la anterior no', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      const token = await recuperar(p.email);
      await cambiarClave(token, p.email, CLAVE_NUEVA).expect(200);

      await login(p.email, CLAVE_NUEVA).expect(200);
      await login(p.email, CLAVE_ORIGINAL).expect(400);
    });

    it('el token usado no permite cambiar la clave aunque se pida otra vez con el mismo valor', async () => {
      const p = await personaConClave(CLAVE_ORIGINAL);
      const token = await recuperar(p.email);
      await cambiarClave(token, p.email, CLAVE_NUEVA).expect(200);

      await cambiarClave(token, p.email, CLAVE_ORIGINAL).expect(400);
      await login(p.email, CLAVE_NUEVA).expect(200);
    });
  });
});
