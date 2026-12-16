import { INestApplication, Logger } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

type Persona = Awaited<ReturnType<typeof crearPersona>>;
const NIVELES = ['log', 'warn', 'error', 'debug', 'verbose'] as const;

describe('Logs de caché: lecturas por módulo y Redis caído', () => {
  let app: INestApplication;
  let db: DataSource;
  let a: Persona;
  let lineas: { contexto: string; texto: string }[];
  const entorno = { ...process.env };
  const cache = () =>
    app.get(CACHE_MANAGER) as unknown as Record<string, jest.Mock>;
  const de = (contexto: string) =>
    lineas.filter((l) => l.contexto === contexto).map((l) => l.texto);

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    a = await crearPersona(app, db);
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

  describe('categorías usan la caché', () => {
    it('el listado y el detalle dan fallo y luego acierto', async () => {
      await a.get('/categorias').expect(200);
      await a.get('/categorias').expect(200);
      await a.get(`/categorias/${a.egresoId}`).expect(200);
      await a.get(`/categorias/${a.egresoId}`).expect(200);
      expect(de('Cache')).toEqual([
        `evento=cache_fallo modulo=categorias usuario=${a.id}`,
        `evento=cache_acierto modulo=categorias usuario=${a.id}`,
        `evento=cache_fallo modulo=categorias usuario=${a.id}`,
        `evento=cache_acierto modulo=categorias usuario=${a.id}`,
      ]);
    });

    it('una escritura invalida y el siguiente listado refleja el cambio', async () => {
      const antes = (await a.get('/categorias').expect(200)).body.data
        .categorias.length;
      await a
        .post('/categorias', { nombre: 'Nueva cat', tipo: 'Egreso' })
        .expect(201);
      const despues = (await a.get('/categorias').expect(200)).body.data
        .categorias.length;
      expect(despues).toBe(antes + 1);
      expect(de('Cache')).toContain(
        `evento=cache_invalidado modulo=categorias usuario=${a.id}`,
      );
    });

    it('no mezcla categorías entre usuarios', async () => {
      const b = await crearPersona(app, db);
      await a.get('/categorias').expect(200);
      await b.get(`/categorias/${a.egresoId}`).expect(404);
    });
  });

  describe('Redis caído: la lectura sigue y el log lo dice', () => {
    it.each([
      ['/cuentas', 'cuentas'],
      ['/movimientos', 'movimientos'],
      ['/categorias', 'categorias'],
    ])('%s registra cache_omitida y responde 200', async (ruta, modulo) => {
      jest.spyOn(cache(), 'get').mockRejectedValue(new Error('ECONNREFUSED'));
      await a.get(ruta).expect(200);
      expect(de('Cache')).toEqual([
        `evento=cache_omitida modulo=${modulo} usuario=${a.id}`,
      ]);
    });

    it('durante la pausa cada lectura sigue dejando su evento', async () => {
      jest.spyOn(cache(), 'get').mockRejectedValue(new Error('ECONNREFUSED'));
      await a.get('/cuentas').expect(200);
      await a.get('/cuentas').expect(200);
      expect(de('Cache')).toEqual([
        `evento=cache_omitida modulo=cuentas usuario=${a.id}`,
        `evento=cache_omitida modulo=cuentas usuario=${a.id}`,
      ]);
    });

    it('si falla al invalidar, la escritura funciona y deja cache_omitida', async () => {
      jest.spyOn(cache(), 'del').mockRejectedValue(new Error('ECONNREFUSED'));
      await a
        .post('/categorias', { nombre: 'Sin redis', tipo: 'Egreso' })
        .expect(201);
      expect(de('Cache')).toEqual([
        `evento=cache_omitida modulo=categorias usuario=${a.id}`,
        `evento=cache_omitida modulo=movimientos usuario=${a.id}`,
      ]);
    });

    it('el mensaje no incluye contraseña, host ni datos del error', async () => {
      jest
        .spyOn(cache(), 'get')
        .mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.9:6379'));
      await a.get('/cuentas').expect(200);
      expect(de('Cache').join('\n')).not.toMatch(/10\.0\.0\.9|ECONNREFUSED/);
    });
  });
});
