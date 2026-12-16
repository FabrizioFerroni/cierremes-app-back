import { CifradoService } from '@/shared/cifrado/cifrado.service';
import { BadRequestException, INestApplication, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Cache, caching } from 'cache-manager';
import * as request from 'supertest';
import { crearApp, crearPersona } from '../support/app';
import { cifrar, publicaDeTest } from '../support/cifrado';

const CLAVE = 'Clave-De-Prueba-1234';
const MINUTO = 60_000;
const SOLICITUD_NO_VALIDA = /Solicitud no válida/;

describe('Protección contra repetición de X-Client-Data', () => {
  afterEach(() => jest.restoreAllMocks());

  describe('CifradoService', () => {
    const abrir = (cabecera: string, servicio = new CifradoService()) =>
      servicio.descifrar(cabecera);

    it('acepta ts reciente y nonce nuevo, y los quita del resultado', async () => {
      const resultado = await abrir(cifrar({ email: 'a@b.c' }));
      expect(resultado).toEqual({ email: 'a@b.c' });
    });

    it.each([
      ['3 minutos atrás', Date.now() - 3 * MINUTO],
      ['10 segundos en el futuro', Date.now() + 10_000],
      ['3 minutos en el futuro', Date.now() + 3 * MINUTO],
      ['texto', 'ayer'],
      ['decimal', 1.5],
    ])('rechaza ts %s', async (_nombre, ts) => {
      await expect(
        abrir(
          cifrar({ email: 'a@b.c' }, publicaDeTest(), { ts: ts as number }),
        ),
      ).rejects.toThrow(SOLICITUD_NO_VALIDA);
    });

    it('acepta un ts de hace casi 2 minutos', async () => {
      const ts = Date.now() - 2 * MINUTO + 5_000;
      await expect(
        abrir(cifrar({ a: 1 }, publicaDeTest(), { ts })),
      ).resolves.toEqual({ a: 1 });
    });

    it.each([
      ['sin ts', { ts: null }],
      ['sin nonce', { nonce: null }],
      ['nonce vacío', { nonce: '' }],
      ['nonce corto', { nonce: 'abc' }],
      ['nonce de más de 128 caracteres', { nonce: 'a'.repeat(129) }],
    ])('rechaza %s', async (_nombre, opciones) => {
      await expect(
        abrir(cifrar({ a: 1 }, publicaDeTest(), opciones)),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza el mismo nonce una segunda vez', async () => {
      const servicio = new CifradoService();
      const opciones = { nonce: 'n'.repeat(32) };
      await abrir(cifrar({ a: 1 }, publicaDeTest(), opciones), servicio);
      await expect(
        abrir(cifrar({ a: 2 }, publicaDeTest(), opciones), servicio),
      ).rejects.toThrow(SOLICITUD_NO_VALIDA);
    });

    it('acepta dos peticiones con nonces distintos', async () => {
      const servicio = new CifradoService();
      await abrir(cifrar({ a: 1 }), servicio);
      await expect(abrir(cifrar({ a: 1 }), servicio)).resolves.toEqual({
        a: 1,
      });
    });

    it.each([16, 24])('rechaza una clave AES de %s bytes', async (bytes) => {
      await expect(
        abrir(cifrar({ a: 1 }, publicaDeTest(), { bytesClave: bytes as 16 })),
      ).rejects.toThrow(SOLICITUD_NO_VALIDA);
    });

    it.each([8, 16])('rechaza un IV de %s bytes', async (bytesIv) => {
      await expect(
        abrir(cifrar({ a: 1 }, publicaDeTest(), { bytesIv })),
      ).rejects.toThrow(SOLICITUD_NO_VALIDA);
    });

    describe('con el almacén compartido (Redis)', () => {
      let almacen: Cache;
      beforeEach(async () => {
        almacen = await caching('memory');
      });

      it('otra instancia también rechaza el nonce ya usado', async () => {
        const opciones = { nonce: 'r'.repeat(32) };
        const a = new CifradoService(almacen);
        const b = new CifradoService(almacen);
        await abrir(cifrar({ a: 1 }, publicaDeTest(), opciones), a);
        await expect(
          abrir(cifrar({ a: 1 }, publicaDeTest(), opciones), b),
        ).rejects.toThrow(SOLICITUD_NO_VALIDA);
      });

      it('si Redis falla no bloquea, avisa sin el contenido y sigue rechazando repetidos', async () => {
        const aviso = jest
          .spyOn(Logger.prototype, 'warn')
          .mockImplementation(() => undefined);
        const roto = {
          get: async () => {
            throw new Error('ECONNREFUSED');
          },
          set: async () => {
            throw new Error('ECONNREFUSED');
          },
          store: {},
        } as unknown as Cache;
        const servicio = new CifradoService(roto);
        const opciones = { nonce: 'f'.repeat(32) };
        const cabecera = cifrar(
          { email: 'secreto@x.y' },
          publicaDeTest(),
          opciones,
        );

        await expect(abrir(cabecera, servicio)).resolves.toEqual({
          email: 'secreto@x.y',
        });
        await expect(
          abrir(cifrar({ a: 1 }, publicaDeTest(), opciones), servicio),
        ).rejects.toThrow(SOLICITUD_NO_VALIDA);

        expect(aviso).toHaveBeenCalled();
        const texto = JSON.stringify(aviso.mock.calls);
        expect(texto).not.toContain('secreto@x.y');
        expect(texto).not.toContain(opciones.nonce);
        expect(texto).not.toContain(cabecera);
      });

      it('si Redis se cuelga, responde sin esperar más de un segundo', async () => {
        jest
          .spyOn(Logger.prototype, 'warn')
          .mockImplementation(() => undefined);
        const colgado = {
          get: () => new Promise(() => undefined),
          set: () => new Promise(() => undefined),
          store: {},
        } as unknown as Cache;
        const inicio = Date.now();
        await expect(
          abrir(cifrar({ a: 1 }), new CifradoService(colgado)),
        ).resolves.toEqual({ a: 1 });
        expect(Date.now() - inicio).toBeLessThan(1000);
      });
    });
  });

  describe('por HTTP', () => {
    let app: INestApplication;
    let email: string;
    beforeAll(async () => {
      const creada = await crearApp();
      app = creada.app;
      const p = await crearPersona(app, creada.db);
      email = p.email;
      await creada.db
        .getRepository('UsuarioEntity')
        .update(p.id, { password: await bcrypt.hash(CLAVE, 10) });
    });
    afterAll(() => app.close());

    const entrar = (cabecera: string) =>
      request(app.getHttpServer())
        .post('/auth/iniciarsesion')
        .set('X-Client-Data', cabecera);

    it('la misma cabecera reenviada responde 400', async () => {
      const cabecera = cifrar({ email, password: CLAVE });
      await entrar(cabecera).expect(200);
      const repetida = await entrar(cabecera).expect(400);
      expect(repetida.body.message.message).toBe('Solicitud no válida');
    });

    it('un ts vencido responde 400 y uno vigente 200', async () => {
      const vieja = cifrar({ email, password: CLAVE }, publicaDeTest(), {
        ts: Date.now() - 3 * MINUTO,
      });
      await entrar(vieja).expect(400);
      await entrar(cifrar({ email, password: CLAVE })).expect(200);
    });
  });
});
