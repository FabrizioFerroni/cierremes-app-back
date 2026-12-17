import { INestApplication, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { generateKeyPairSync } from 'crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { MailService } from '@/core/services/mail.service';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { cifrar, publicaDeTest } from '../support/cifrado';
import { crearApp, crearPersona, saldoDe } from '../support/app';

const CABECERA = 'X-Client-Data';
const CLAVE = 'Clave-De-Prueba-1234';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

const movimiento = (p: Persona, extra: object = {}) => ({
  tipo: 'Egreso',
  estado: 1,
  fecha: '2026-12-01',
  concepto: 'compra',
  movimiento: 100,
  categoria_id: p.egresoId,
  cuenta_id: p.cuentaId,
  ...extra,
});

function entorno(nodeEnv: string, cifradoActivo?: string) {
  process.env.NODE_ENV = nodeEnv;
  if (cifradoActivo === undefined) delete process.env.ENCRYPTION_ENABLED;
  else process.env.ENCRYPTION_ENABLED = cifradoActivo;
}

async function usuarioConClave(app: INestApplication, db: DataSource) {
  const p = await crearPersona(app, db);
  await db
    .getRepository('UsuarioEntity')
    .update(p.id, { password: await bcrypt.hash(CLAVE, 10) });
  return p;
}

describe('Cifrado en X-Client-Data (FR-20)', () => {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    ENCRYPTION_ENABLED: process.env.ENCRYPTION_ENABLED,
  };
  afterAll(() => Object.assign(process.env, original));

  describe.each([
    ['stg', 'false'],
    ['prod', undefined],
    ['dev', undefined],
  ])('NODE_ENV=%s ENCRYPTION_ENABLED=%s', (nodeEnv, activo) => {
    let app: INestApplication;
    let db: DataSource;
    let p: Persona;

    beforeAll(async () => {
      entorno(nodeEnv, activo);
      ({ app, db } = await crearApp());
      p = await usuarioConClave(app, db);
    });
    afterAll(() => app.close());

    const http = () => request(app.getHttpServer());

    it.each([
      'iniciarsesion',
      'registrarse',
      'verificar/abc',
      'olvide-clave',
      'cambiar-clave/abc',
      'refresh',
    ])('POST auth/%s en claro responde 400', async (ruta) => {
      await http()
        .post(`/auth/${ruta}`)
        .send({ email: p.email, password: CLAVE, token: 'abc' })
        .expect(400);
    });

    it('GET auth/profile exige la cabecera', async () => {
      await p.get('/auth/profile').expect(400);
      await p.get('/auth/profile').set(CABECERA, cifrar({})).expect(200);
    });

    it('inicia sesión con las credenciales cifradas', async () => {
      const res = await http()
        .post('/auth/iniciarsesion')
        .set(CABECERA, cifrar({ email: p.email, password: CLAVE }))
        .expect(200);
      expect(res.body.data.access_token).toBeDefined();
    });

    it('movimientos en claro: se guardan y ajustan el saldo', async () => {
      await p.post('/movimientos', movimiento(p)).expect(201);
      expect(await saldoDe(db, p.cuentaId)).toBe(400);
      const [fila] = (await p.get('/movimientos').expect(200)).body.data
        .movimientos;
      await p.put(`/movimientos/${fila.id}`, { movimiento: 50 }).expect(200);
      await p.delete(`/movimientos/${fila.id}`).expect(200);
      await p.post(`/movimientos/${fila.id}`).expect(200);
      expect(await saldoDe(db, p.cuentaId)).toBe(450);
    });

    it('cuentas en claro: alta, edición, baja y restauración', async () => {
      await p
        .post('/cuentas', {
          nombre: 'Banco',
          saldo: 0,
          moneda: 'ARS',
          tipo: TipoCuenta.EFECTIVO,
        })
        .expect(201);
      const lista = await p.get('/cuentas').expect(200);
      const nueva = lista.body.data.cuentas.find(
        (c: { nombre: string }) => c.nombre === 'Banco',
      );
      const url = `/cuentas/${nueva.id}`;
      await p.put(url, { nombre: 'Caja' }).expect(200);
      await p.delete(url).expect(200);
      await p.post(url).expect(200);
    });

    it('cambiar los datos de usuario en claro: 400', async () => {
      await p.put(`/usuarios/${p.id}`, { nombre: 'Bea' }).expect(400);
    });

    it('registra un usuario con los datos cifrados', async () => {
      const correo = jest
        .spyOn(MailService.prototype, 'sendMail')
        .mockResolvedValue({ ok: true } as never);
      const email = `${nodeEnv}-nuevo@test.local`;
      await http()
        .post('/auth/registrarse')
        .set(
          CABECERA,
          cifrar({
            nombre: 'Nora',
            apellido: 'Nueva',
            email,
            password: CLAVE + '!',
            confirm_password: CLAVE + '!',
          }),
        )
        .expect(201);
      correo.mockRestore();
      expect(await db.getRepository('UsuarioEntity').countBy({ email })).toBe(
        1,
      );
    });

    it('consultar no exige cifrado', async () => {
      await p.get('/movimientos').expect(200);
      await p.get('/cuentas').expect(200);
    });
  });

  describe('dev con ENCRYPTION_ENABLED=false', () => {
    let app: INestApplication;
    let db: DataSource;
    let p: Persona;

    beforeAll(async () => {
      entorno('dev', 'false');
      ({ app, db } = await crearApp());
      p = await usuarioConClave(app, db);
    });
    afterAll(() => app.close());

    it('acepta movimientos en claro', async () => {
      await p.post('/movimientos', movimiento(p)).expect(201);
      expect(await saldoDe(db, p.cuentaId)).toBe(400);
    });

    it('login y cambio de datos de usuario siguen exigiendo cifrado', async () => {
      await request(app.getHttpServer())
        .post('/auth/iniciarsesion')
        .send({ email: p.email, password: CLAVE })
        .expect(400);
      await p.put(`/usuarios/${p.id}`, { nombre: 'Bea' }).expect(400);
    });
  });

  describe('cabecera inválida y secretos', () => {
    let app: INestApplication;
    let db: DataSource;
    let p: Persona;

    beforeAll(async () => {
      entorno('stg');
      ({ app, db } = await crearApp());
      p = await usuarioConClave(app, db);
    });
    afterAll(() => app.close());

    const otraClave = () =>
      generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      }).publicKey;

    const alterar = (valor: string) => {
      const [clave, iv, datos] = valor.split('.');
      const bytes = Buffer.from(datos, 'base64');
      bytes[0] ^= 1;
      return [clave, iv, bytes.toString('base64')].join('.');
    };

    const credenciales = () => ({ email: p.email, password: CLAVE });
    const entrar = () =>
      request(app.getHttpServer()).post('/auth/iniciarsesion');

    it.each([
      ['vacía', () => ''],
      ['basura', () => 'no-es-cifrado'],
      [
        'incompleta',
        () => cifrar(credenciales()).split('.').slice(0, 2).join('.'),
      ],
      ['alterada', () => alterar(cifrar(credenciales()))],
      ['de otra clave', () => cifrar(credenciales(), otraClave())],
      ['que no es un objeto', () => cifrar([1, 2])],
    ])('%s: 400 genérico', async (_caso, valor) => {
      const res = await entrar().set(CABECERA, valor()).expect(400);
      expect(res.body.message.message).toBe('Solicitud no válida');
      expect(JSON.stringify(res.body)).not.toMatch(/stack|decrypt|OAEP|tag/i);
    });

    it('cabecera válida con datos también en el cuerpo: 400', async () => {
      await entrar()
        .set(CABECERA, cifrar(credenciales()))
        .send(credenciales())
        .expect(400);
    });

    it('entrega la clave pública vigente sin sesión', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/clave-publica')
        .expect(200);
      expect(res.body.data.clavePublica).toBe(publicaDeTest());
      expect(res.body.data.id).toMatch(/^[0-9a-f]{16}$/);
      expect(JSON.stringify(res.body)).not.toContain('PRIVATE');
    });

    it('un error interno no deja ver los datos de la petición', async () => {
      const escrito: string[] = [];
      const espia = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation((...args) => {
          escrito.push(args.map((a) => String(a?.stack ?? a)).join(' '));
          escrito.push(JSON.stringify(args));
        });
      const res = await p
        .post(
          '/movimientos',
          movimiento(p, { concepto: 'alias.secreto.cbu', movimiento: 1e20 }),
        )
        .expect(500);
      espia.mockRestore();
      expect(escrito.length).toBeGreaterThan(0);
      expect(escrito.join(' ')).not.toMatch(
        /alias\.secreto\.cbu|1e\+?20|100000000000000000000/,
      );
      expect(JSON.stringify(res.body)).not.toMatch(
        /alias\.secreto\.cbu|1e\+?20|100000000000000000000/,
      );
    });
  });

  describe('registros y rotación de clave', () => {
    it('AC-20.6: una petición correcta no deja sus datos en los logs', async () => {
      entorno('dev'); // el entorno que más registra: todas las consultas
      const escrito: string[] = [];
      const espias = (
        ['log', 'warn', 'error', 'debug', 'verbose'] as const
      ).map((nivel) =>
        jest.spyOn(Logger.prototype, nivel).mockImplementation((...args) => {
          escrito.push(JSON.stringify(args));
        }),
      );
      const { app, db } = await crearApp();
      const p = await usuarioConClave(app, db);
      escrito.length = 0;

      await request(app.getHttpServer())
        .post('/auth/iniciarsesion')
        .set(CABECERA, cifrar({ email: p.email, password: CLAVE }))
        .expect(200);
      await p
        .post(
          '/movimientos',
          movimiento(p, { concepto: 'alias.secreto', movimiento: 123.45 }),
        )
        .expect(201);
      espias.forEach((espia) => espia.mockRestore());
      await app.close();

      const todo = escrito.join(' ');
      expect(todo).toContain('INSERT INTO'); // se estaba registrando
      expect(todo).not.toContain(CLAVE);
      expect(todo).not.toContain(p.email);
      expect(todo).not.toMatch(/alias\.secreto|123\.45/);
    });

    it('AC-20.7: tras rotar la clave, se vuelve a pedir y funciona', async () => {
      entorno('stg');
      const anterior = await crearApp();
      const vieja = await request(anterior.app.getHttpServer()).get(
        '/auth/clave-publica',
      );
      await anterior.app.close();

      const ruta = process.env.PATH_PRIVATE_KEY;
      const carpeta = mkdtempSync(join(tmpdir(), 'cierremes-rotada-'));
      const nueva = join(carpeta, 'private.pem');
      writeFileSync(
        nueva,
        generateKeyPairSync('rsa', {
          modulusLength: 2048,
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: {
            type: 'pkcs8',
            format: 'pem',
            cipher: 'aes-256-cbc',
            passphrase: process.env.PASSWORD_PRIVATE_KEY,
          },
        }).privateKey,
        { mode: 0o600 },
      );
      process.env.PATH_PRIVATE_KEY = nueva;
      try {
        const { app, db } = await crearApp();
        const p = await usuarioConClave(app, db);
        const credenciales = { email: p.email, password: CLAVE };
        const entrar = (publica: string) =>
          request(app.getHttpServer())
            .post('/auth/iniciarsesion')
            .set(CABECERA, cifrar(credenciales, publica));

        await entrar(vieja.body.data.clavePublica).expect(400);
        const actual = await request(app.getHttpServer())
          .get('/auth/clave-publica')
          .expect(200);
        expect(actual.body.data.id).not.toBe(vieja.body.data.id);
        await entrar(actual.body.data.clavePublica).expect(200);
        await app.close();
      } finally {
        process.env.PATH_PRIVATE_KEY = ruta;
        rmSync(carpeta, { recursive: true, force: true });
      }
    });
  });

  describe('arranque', () => {
    // Un arranque fallido sigue creando piezas un instante: se esperan antes de cerrar.
    afterAll(() => new Promise((ok) => setTimeout(ok, 500)));

    it.each(['prod', 'production'])(
      'en %s no arranca con ENCRYPTION_ENABLED=false',
      async (nodeEnv) => {
        entorno(nodeEnv, 'false');
        await expect(crearApp()).rejects.toThrow(/ENCRYPTION_ENABLED/);
      },
    );

    it('no arranca si falta la clave privada', async () => {
      entorno('dev');
      const ruta = process.env.PATH_PRIVATE_KEY;
      process.env.PATH_PRIVATE_KEY = '/no/existe.pem';
      await expect(crearApp()).rejects.toThrow(/PATH_PRIVATE_KEY/);
      process.env.PATH_PRIVATE_KEY = ruta;
    });
  });
});
