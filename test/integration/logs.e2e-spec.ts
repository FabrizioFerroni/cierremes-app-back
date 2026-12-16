import { MailService } from '@/core/services/mail.service';
import { INestApplication, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { generateKeyPairSync } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';
import { cifrar } from '../support/cifrado';

const CLAVE = 'Clave-De-Prueba-1234';
const NIVELES = ['log', 'warn', 'error', 'debug', 'verbose'] as const;

describe('Logs de peticiones y de eventos de auth', () => {
  let app: INestApplication;
  let db: DataSource;
  let persona: Awaited<ReturnType<typeof crearPersona>>;
  let lineas: { contexto: string; texto: string }[];
  const entorno = { ...process.env };

  const salida = () => lineas.map((l) => l.texto).join('\n');
  const de = (contexto: string) =>
    lineas.filter((l) => l.contexto === contexto).map((l) => l.texto);
  const http = () => request(app.getHttpServer());
  const enviar = (ruta: string, datos: object, opciones?: object) =>
    http()
      .post(`/auth/${ruta}`)
      .set('X-Client-Data', cifrar(datos, undefined, opciones));
  const login = (email = persona.email, password = CLAVE) =>
    enviar('iniciarsesion', { email, password });

  beforeAll(async () => {
    ({ app, db } = await crearApp());
    persona = await crearPersona(app, db);
    await db
      .getRepository('UsuarioEntity')
      .update(persona.id, { password: await bcrypt.hash(CLAVE, 10) });
  });
  afterAll(() => app.close());

  beforeEach(() => {
    process.env.LOG_LEVEL = 'todo';
    lineas = [];
    for (const nivel of NIVELES) {
      jest.spyOn(Logger.prototype, nivel).mockImplementation(function (
        this: any,
        mensaje: unknown,
      ) {
        lineas.push({ contexto: this.context, texto: String(mensaje) });
      });
    }
  });
  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...entorno };
  });

  describe('una línea por petición', () => {
    it('trae método, ruta, código, duración y usuario', async () => {
      await persona.get('/movimientos').expect(200);
      expect(de('Peticion')).toEqual([
        expect.stringMatching(
          new RegExp(`^GET /movimientos 200 \\d+ms usuario=${persona.id}$`),
        ),
      ]);
    });

    it('sin sesión no hay usuario y el 401 se registra como aviso', async () => {
      await http().get('/movimientos').expect(401);
      expect(de('Peticion')).toEqual([
        expect.stringMatching(/^GET \/movimientos 401 \d+ms$/),
      ]);
      expect(lineas.find((l) => l.contexto === 'Peticion').texto).not.toContain(
        'usuario=',
      );
    });

    it('no incluye query, body, token ni parámetros de la ruta', async () => {
      const jwt = new JwtService().sign(
        { id: persona.id, email: persona.email },
        { secret: process.env.SECRET_JWT, expiresIn: '5m' },
      );
      await http()
        .get('/movimientos?texto=reservado-123')
        .set('Authorization', `Bearer ${jwt}`);
      await http()
        .post('/auth/verificar/token-en-la-ruta-987')
        .set('X-Client-Data', 'cabecera-secreta-555')
        .send({})
        .expect(400);
      const texto = salida();
      expect(texto).not.toContain('reservado-123');
      expect(texto).not.toContain('token-en-la-ruta-987');
      expect(texto).not.toContain('cabecera-secreta-555');
      expect(texto).not.toContain(jwt);
      expect(de('Peticion')[0]).toMatch(
        /^GET \/movimientos \d+ \d+ms usuario=/,
      );
      expect(de('Peticion')[1]).toMatch(
        /^POST \/auth\/verificar\/:token 400 \d+ms$/,
      );
    });
  });

  describe('eventos de auth', () => {
    it('login correcto', async () => {
      await login().expect(200);
      expect(de('Auth')).toEqual([`evento=login_ok usuario=${persona.id}`]);
    });

    it('login fallido por clave o por usuario inexistente', async () => {
      await login(persona.email, 'otra-Clave-9999').expect(400);
      await login('nadie@test.local').expect(404);
      expect(de('Auth')).toEqual([
        'evento=login_fallido motivo=credenciales_invalidas',
        'evento=login_fallido motivo=credenciales_invalidas',
      ]);
    });

    it('registro y refresco de token', async () => {
      jest
        .spyOn(MailService.prototype, 'sendMail')
        .mockResolvedValue({ ok: true } as never);
      const sesion = (await login().expect(200)).body.data;
      lineas.length = 0;

      await enviar('refresh', { token: sesion.refresh_token }).expect(200);
      await enviar('refresh', { token: 'no-es-un-jwt' }).expect(400);
      await enviar('registrarse', {
        nombre: 'Nora',
        apellido: 'Nueva',
        email: `nueva-${persona.email}`,
        password: `${CLAVE}!`,
        confirm_password: `${CLAVE}!`,
      }).expect(201);

      expect(de('Auth')).toEqual([
        'evento=refresco_ok',
        'evento=refresco_fallido',
        'evento=registro_ok',
      ]);
    });

    it('cada rechazo de cifrado trae su motivo genérico', async () => {
      const otraPublica = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      }).publicKey;
      const nonce = 'n'.repeat(32);
      const mal = (cabecera: string) =>
        http().post('/auth/iniciarsesion').set('X-Client-Data', cabecera);
      const datos = { email: persona.email, password: CLAVE };

      await mal('esto-no-es-una-cabecera').send().expect(400);
      await mal(cifrar(datos, undefined, { ts: Date.now() - 600_000 }))
        .send()
        .expect(400);
      await mal(cifrar(datos, undefined, { nonce }))
        .send()
        .expect(200);
      await mal(cifrar(datos, undefined, { nonce }))
        .send()
        .expect(400);
      await mal(cifrar(datos, otraPublica)).send().expect(400);
      await http().post('/auth/iniciarsesion').send(datos).expect(400);

      expect(de('Cifrado')).toEqual([
        'evento=cifrado_rechazado motivo=formato',
        'evento=cifrado_rechazado motivo=ts_vencido',
        'evento=cifrado_rechazado motivo=nonce_repetido',
        'evento=cifrado_rechazado motivo=clave_no_valida',
        'evento=cifrado_rechazado motivo=formato',
      ]);
    });
  });

  describe('cero exposición (FR-20)', () => {
    it('ni la contraseña, ni el token, ni X-Client-Data aparecen', async () => {
      jest
        .spyOn(MailService.prototype, 'sendMail')
        .mockResolvedValue({ ok: true } as never);
      const cabecera = cifrar({ email: persona.email, password: CLAVE });
      const respuesta = await http()
        .post('/auth/iniciarsesion')
        .set('X-Client-Data', cabecera)
        .expect(200);
      const { access_token, refresh_token } = respuesta.body.data;

      // Repetir la misma cabecera, un login fallido y un refresco.
      await http()
        .post('/auth/iniciarsesion')
        .set('X-Client-Data', cabecera)
        .expect(400);
      await login(persona.email, 'Clave-Equivocada-77').expect(400);
      await enviar('refresh', { token: refresh_token }).expect(200);
      await persona.get('/auth/profile').set('X-Client-Data', cifrar({}));
      await http()
        .get('/movimientos')
        .set('Authorization', `Bearer ${access_token}`);

      const texto = salida();
      expect(texto).toContain('evento=login_ok');
      for (const secreto of [
        CLAVE,
        'Clave-Equivocada-77',
        access_token,
        refresh_token,
        cabecera,
        cabecera.split('.')[0],
        cabecera.split('.')[2],
        persona.email,
      ]) {
        expect(texto).not.toContain(secreto);
      }
      expect(texto).not.toMatch(/Bearer|authorization|x-client-data/i);
    });
  });

  describe('nivel y entorno', () => {
    it('LOG_LEVEL=off no registra nada', async () => {
      process.env.LOG_LEVEL = 'off';
      await persona.get('/movimientos').expect(200);
      await login().expect(200);
      expect(de('Peticion')).toEqual([]);
      expect(de('Auth')).toEqual([]);
    });

    it('LOG_LEVEL=auth registra eventos pero no peticiones', async () => {
      process.env.LOG_LEVEL = 'auth';
      await persona.get('/movimientos').expect(200);
      await login().expect(200);
      expect(de('Peticion')).toEqual([]);
      expect(de('Auth')).toHaveLength(1);
    });

    it('sin LOG_LEVEL se activa solo en desarrollo', async () => {
      delete process.env.LOG_LEVEL;
      process.env.NODE_ENV = 'test';
      await persona.get('/movimientos').expect(200);
      expect(de('Peticion')).toEqual([]);
      process.env.NODE_ENV = 'development';
      await persona.get('/movimientos').expect(200);
      expect(de('Peticion')).toHaveLength(1);
    });

    it('en producción no hay log de peticiones ni id de usuario aunque LOG_LEVEL=todo', async () => {
      process.env.NODE_ENV = 'production';
      await persona.get('/movimientos').expect(200);
      await login().expect(200);
      await login(persona.email, 'otra-Clave-9999').expect(400);
      expect(de('Peticion')).toEqual([]);
      expect(de('Auth')).toEqual([
        'evento=login_ok',
        'evento=login_fallido motivo=credenciales_invalidas',
      ]);
      expect(salida()).not.toContain(persona.id);
    });
  });
});
