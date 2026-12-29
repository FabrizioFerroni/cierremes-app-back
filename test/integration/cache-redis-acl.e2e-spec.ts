import { INestApplication, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// Issue #24: la caché contra Redis 6.2 con ACL real (usuario de CI, default desactivado).
// Estas pruebas fallan si el CI no pasa REDIS_USERNAME y REDIS_PASSWORD.

type Persona = Awaited<ReturnType<typeof crearPersona>>;

describe('Caché con Redis ACL (issue #24)', () => {
  const entorno = { ...process.env };
  const usuarioCi = process.env.REDIS_USERNAME ?? '';
  const claveCi = process.env.REDIS_PASSWORD ?? '';

  it('el CI pasa credenciales ACL reales a Redis', () => {
    expect(process.env.TEST_REDIS_REAL).toBe('true');
    if (!usuarioCi) throw new Error('falta REDIS_USERNAME: el CI no usa ACL');
    if (!claveCi) throw new Error('falta REDIS_PASSWORD: el CI no usa ACL');
  });

  describe('con las credenciales del CI', () => {
    let app: INestApplication;
    let db: DataSource;
    let a: Persona;
    let lineas: { contexto: string; texto: string }[];
    const de = (contexto: string) =>
      lineas.filter((l) => l.contexto === contexto).map((l) => l.texto);

    beforeAll(async () => {
      process.env.TEST_REDIS_REAL = 'true';
      process.env.REDIS_USERNAME = usuarioCi;
      process.env.REDIS_PASSWORD = claveCi;
      ({ app, db } = await crearApp());
    });
    afterAll(async () => {
      await app?.close();
      process.env = { ...entorno };
    });

    beforeEach(async () => {
      process.env.LOG_LEVEL = 'todo';
      a = await crearPersona(app, db);
      lineas = [];
      for (const nivel of [
        'log',
        'warn',
        'error',
        'debug',
        'verbose',
      ] as const) {
        jest.spyOn(Logger.prototype, nivel).mockImplementation(function (
          this: any,
          mensaje: unknown,
        ) {
          lineas.push({ contexto: this.context, texto: String(mensaje) });
        });
      }
    });
    afterEach(() => jest.restoreAllMocks());

    it('con usuario y clave correctos la caché guarda y lee (fallo y luego acierto)', async () => {
      await a.get('/categorias').expect(200);
      await a.get('/categorias').expect(200);
      expect(de('Cache')).toEqual([
        `evento=cache_fallo modulo=categorias usuario=${a.id}`,
        `evento=cache_acierto modulo=categorias usuario=${a.id}`,
      ]);
    });
  });

  describe('con clave incorrecta', () => {
    let app: INestApplication;
    let db: DataSource;
    let a: Persona;
    let lineas: { contexto: string; texto: string }[];
    const de = (contexto: string) =>
      lineas.filter((l) => l.contexto === contexto).map((l) => l.texto);

    beforeAll(async () => {
      process.env.TEST_REDIS_REAL = 'true';
      process.env.REDIS_USERNAME = usuarioCi;
      process.env.REDIS_PASSWORD = `${claveCi}-incorrecta`;
      ({ app, db } = await crearApp());
    });
    afterAll(async () => {
      await app?.close();
      process.env = { ...entorno };
    });

    beforeEach(async () => {
      process.env.LOG_LEVEL = 'todo';
      a = await crearPersona(app, db);
      lineas = [];
      for (const nivel of [
        'log',
        'warn',
        'error',
        'debug',
        'verbose',
      ] as const) {
        jest.spyOn(Logger.prototype, nivel).mockImplementation(function (
          this: any,
          mensaje: unknown,
        ) {
          lineas.push({ contexto: this.context, texto: String(mensaje) });
        });
      }
    });
    afterEach(() => jest.restoreAllMocks());

    it('la API sigue respondiendo 200 y registra cache_omitida', async () => {
      await a.get('/categorias').expect(200);
      await a.get('/cuentas').expect(200);
      expect(de('Cache')).toEqual(
        expect.arrayContaining([
          `evento=cache_omitida modulo=categorias usuario=${a.id}`,
        ]),
      );
    });
  });
});
