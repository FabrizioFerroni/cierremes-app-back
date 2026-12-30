import { INestApplication, Logger } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { TokenController } from '@/api/token/controller/token.controller';
import { crearApp, crearPersona } from '../support/app';
import { cifrar } from '../support/cifrado';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

const NIVELES = ['log', 'warn', 'error', 'debug', 'verbose'] as const;
const UUID = '[0-9a-f-]{36}';
const MONTO = 98765.43;
const CONCEPTO = 'Concepto-Reservado-XYZ';
const DESCRIPCION = 'Descripcion-Reservada-QWE';
const AUSENTE = '00000000-0000-4000-8000-000000000000';

describe('Logs de todos los módulos', () => {
  let app: INestApplication;
  let db: DataSource;
  let a: Persona;
  let b: Persona;
  let lineas: { contexto: string; texto: string }[];
  const entorno = { ...process.env };

  const salida = () => lineas.map((l) => l.texto).join('\n');
  const de = (contexto: string) =>
    lineas.filter((l) => l.contexto === contexto).map((l) => l.texto);
  const http = () => request(app.getHttpServer());
  const ultimo = async (tabla: string, usuario: string) =>
    (
      await db.query(
        `SELECT id FROM ${tabla} WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [usuario],
      )
    )[0].id as string;
  const movimiento = (p: Persona, extra: object = {}) => ({
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto: CONCEPTO,
    movimiento: MONTO,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    ...extra,
  });

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    a = await crearPersona(app, db);
    b = await crearPersona(app, db);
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

  describe('1. peticiones de todos los controladores', () => {
    it('la lista de controladores es la conocida: un controlador nuevo exige test', () => {
      const nombres = app
        .get(DiscoveryService)
        .getControllers()
        .map((c) => c.metatype.name)
        .sort();
      expect(nombres).toEqual([
        'AjustesController',
        'AuthController',
        'CategoriaController',
        'ConsolidadoController',
        'CuentaController',
        'MonedaBaseController',
        'MovimientosController',
        'PerfilController',
        'PresupuestosController',
        'RecurrentesController',
        'StatusController',
        'TarjetasController',
        'TiposCambioController',
        'TokenController',
        'TransferenciasController',
        'UsuarioController',
      ]);
    });

    it('TokenController no tiene rutas: no hay nada que registrar', () => {
      expect(Object.getOwnPropertyNames(TokenController.prototype)).toEqual([
        'constructor',
      ]);
    });

    it.each([
      ['movimientos', '/movimientos', '/movimientos'],
      ['movimientos', '/movimientos/:id', `/movimientos/${AUSENTE}`],
      ['cuentas', '/cuentas', '/cuentas'],
      ['cuentas', '/cuentas/:id', `/cuentas/${AUSENTE}`],
      ['categorias', '/categorias', '/categorias'],
      ['categorias', '/categorias/:id', `/categorias/${AUSENTE}`],
      ['usuarios', '/usuarios', '/usuarios'],
      ['usuarios', '/usuarios/:id', `/usuarios/${AUSENTE}`],
      ['tipos-cambio', '/tipos-cambio', '/tipos-cambio'],
      ['consolidado', '/consolidado', '/consolidado'],
      ['ajustes', '/ajustes/cuenta/:cuentaId', `/ajustes/cuenta/${AUSENTE}`],
      [
        'tarjetas',
        '/tarjetas/cuotas-por-terminar',
        '/tarjetas/cuotas-por-terminar',
      ],
      ['perfil', '/perfil', '/perfil'],
      [
        'multimoneda',
        '/multimoneda/moneda-base-propuesta',
        '/multimoneda/moneda-base-propuesta',
      ],
    ])(
      '%s: GET %s deja su línea con el usuario',
      async (_m, plantilla, url) => {
        await a.get(url);
        expect(de('Peticion')).toEqual([
          expect.stringMatching(
            new RegExp(`^GET ${plantilla} \\d{3} \\d+ms usuario=${a.id}$`),
          ),
        ]);
      },
    );

    it('auth y estado también', async () => {
      await http().get('/estado');
      await http().get('/auth/clave-publica');
      expect(de('Peticion')).toEqual([
        expect.stringMatching(/^GET \/estado 200 \d+ms$/),
        expect.stringMatching(/^GET \/auth\/clave-publica 200 \d+ms$/),
      ]);
    });
  });

  describe('2. eventos por módulo, sin datos financieros', () => {
    it('movimientos: creado, actualizado, borrado, restaurado, listado', async () => {
      await a.post('/movimientos', movimiento(a)).expect(201);
      const id = await ultimo('movimientos', a.id);
      await a.put(`/movimientos/${id}`, { movimiento: 5 }).expect(200);
      await a.delete(`/movimientos/${id}`).expect(200);
      await a.post(`/movimientos/${id}`).expect(200);
      await a.get('/movimientos?page=1&limit=10').expect(200);
      const de_ = (e: string) =>
        `evento=movimiento_${e} usuario=${a.id}` +
        (e === 'listado' ? '' : ` entidad=${id}`);
      expect(de('Datos')).toEqual([
        de_('creado'),
        de_('actualizado'),
        de_('borrado'),
        de_('restaurado'),
        de_('listado'),
      ]);
    });

    it('cuentas: creada, actualizada, borrada, restaurada, listada', async () => {
      await a
        .post('/cuentas', {
          nombre: 'Banco',
          saldo: MONTO,
          moneda: 'ARS',
          tipo: 'Efectivo',
          descripcion: DESCRIPCION,
        })
        .expect(201);
      const id = await ultimo('cuentas', a.id);
      await a.put(`/cuentas/${id}`, { nombre: 'Banco 2' }).expect(200);
      await a.delete(`/cuentas/${id}`).expect(200);
      await a.post(`/cuentas/${id}`).expect(200);
      await a.get('/cuentas?page=1&limit=10').expect(200);
      const de_ = (e: string) =>
        `evento=cuenta_${e} usuario=${a.id}` +
        (e === 'listada' ? '' : ` entidad=${id}`);
      expect(de('Datos')).toEqual([
        de_('creada'),
        de_('actualizada'),
        de_('borrada'),
        de_('restaurada'),
        de_('listada'),
      ]);
    });

    it('categorías: creada, actualizada, borrada, restaurada, listada', async () => {
      await a
        .post('/categorias', {
          nombre: 'Viajes',
          tipo: 'Egreso',
          descripcion: DESCRIPCION,
        })
        .expect(201);
      const id = await ultimo('categorias', a.id);
      await a.put(`/categorias/${id}`, { nombre: 'Viajes 2' }).expect(200);
      await a.delete(`/categorias/${id}`).expect(200);
      await a.post(`/categorias/${id}`).expect(200);
      await a.get('/categorias?page=1&limit=10').expect(200);
      const de_ = (e: string) =>
        `evento=categoria_${e} usuario=${a.id}` +
        (e === 'listada' ? '' : ` entidad=${id}`);
      expect(de('Datos')).toEqual([
        de_('creada'),
        de_('actualizada'),
        de_('borrada'),
        de_('restaurada'),
        de_('listada'),
      ]);
    });

    it('usuarios: actualizado, borrado, restaurado', async () => {
      await a
        .put(`/usuarios/${a.id}`, {})
        .set('X-Client-Data', cifrar({ nombre: 'Ana Maria' }))
        .expect(200);
      await a.delete(`/usuarios/${a.id}`).expect(200);
      await a.post(`/usuarios/${a.id}`).expect(200);
      const linea = (e: string) =>
        `evento=usuario_${e} usuario=${a.id} entidad=${a.id}`;
      expect(de('Datos')).toEqual([
        linea('actualizado'),
        linea('borrado'),
        linea('restaurado'),
      ]);
    });

    it('una operación que falla no deja evento de éxito', async () => {
      await b.put(`/cuentas/${a.cuentaId}`, { nombre: 'robada' }).expect(404);
      await a.post('/movimientos', { concepto: 'incompleto' }).expect(400);
      expect(de('Datos')).toEqual([]);
    });
  });

  describe('3. rechazos con motivo genérico', () => {
    it('validación, datos de otro usuario, permiso y sin sesión', async () => {
      await a.post('/movimientos', { concepto: 'incompleto' }).expect(400);
      await b.get(`/cuentas/${a.cuentaId}`).expect(404);
      await b.put(`/movimientos/${AUSENTE}`, { movimiento: 1 }).expect(404);
      await b.get('/usuarios').expect(403);
      await http().get('/movimientos').expect(401);
      expect(de('Rechazo')).toEqual([
        `evento=rechazo motivo=validacion usuario=${a.id}`,
        `evento=rechazo motivo=no_encontrado usuario=${b.id}`,
        `evento=rechazo motivo=no_encontrado usuario=${b.id}`,
        `evento=rechazo motivo=permiso usuario=${b.id}`,
        'evento=rechazo motivo=permiso',
      ]);
    });

    it('no repite los rechazos que ya tienen evento propio (cifrado)', async () => {
      await http()
        .post('/auth/iniciarsesion')
        .set('X-Client-Data', 'basura')
        .expect(400);
      expect(de('Rechazo')).toEqual([]);
      expect(de('Cifrado')).toHaveLength(1);
    });
  });

  describe('4. caché Redis', () => {
    it('acierto, fallo e invalidación por módulo, sin contenido', async () => {
      await a.get('/movimientos?page=1&limit=10').expect(200);
      await a.get('/movimientos?page=1&limit=10').expect(200);
      await a.post('/movimientos', movimiento(a)).expect(201);
      await a.get('/cuentas?page=1&limit=10').expect(200);
      expect(de('Cache')).toEqual([
        `evento=cache_fallo modulo=movimientos usuario=${a.id}`,
        `evento=cache_acierto modulo=movimientos usuario=${a.id}`,
        `evento=cache_invalidado modulo=movimientos usuario=${a.id}`,
        `evento=cache_invalidado modulo=cuentas usuario=${a.id}`,
        `evento=cache_fallo modulo=cuentas usuario=${a.id}`,
      ]);
    });

    it('categorías invalidan la caché de movimientos', async () => {
      await a
        .post('/categorias', { nombre: 'Otra', tipo: 'Egreso' })
        .expect(201);
      expect(de('Cache')).toEqual([
        `evento=cache_invalidado modulo=categorias usuario=${a.id}`,
        `evento=cache_invalidado modulo=movimientos usuario=${a.id}`,
      ]);
    });
  });

  describe('5. nivel y entorno', () => {
    const hacer = async () => {
      await a.post('/movimientos', movimiento(a)).expect(201);
      await a.get('/movimientos?page=1&limit=10').expect(200);
      await b.get(`/cuentas/${a.cuentaId}`).expect(404);
    };

    it('off: nada', async () => {
      process.env.LOG_LEVEL = 'off';
      await hacer();
      expect(
        lineas.filter((l) => /Peticion|Datos|Cache|Rechazo/.test(l.contexto)),
      ).toEqual([]);
    });

    it('auth: solo rechazos, sin peticiones, datos ni caché', async () => {
      process.env.LOG_LEVEL = 'auth';
      await hacer();
      expect(de('Peticion')).toEqual([]);
      expect(de('Datos')).toEqual([]);
      expect(de('Cache')).toEqual([]);
      expect(de('Rechazo')).toHaveLength(1);
    });

    it('prod aunque LOG_LEVEL=todo: sin peticiones, datos ni caché, y sin usuario', async () => {
      process.env.NODE_ENV = 'production';
      await hacer();
      expect(de('Peticion')).toEqual([]);
      expect(de('Datos')).toEqual([]);
      expect(de('Cache')).toEqual([]);
      expect(de('Rechazo')).toEqual(['evento=rechazo motivo=no_encontrado']);
      expect(salida()).not.toContain(a.id);
      expect(salida()).not.toContain(b.id);
    });
  });

  describe('6. cero exposición en todos los módulos', () => {
    it('ni montos, ni descripciones, ni claves, ni tokens, ni X-Client-Data', async () => {
      const jwt = new JwtService().sign(
        { id: a.id, email: a.email },
        { secret: process.env.SECRET_JWT, expiresIn: '5m' },
      );
      const clave = 'Clave-Nueva-Reservada-77!';
      const cabecera = cifrar({
        nombre: 'Nombre-Reservado-ABC',
        password: clave,
        confirm_password: clave,
      });

      await a
        .post('/movimientos', movimiento(a, { concepto: CONCEPTO }))
        .expect(201);
      const id = await ultimo('movimientos', a.id);
      await a
        .put(`/movimientos/${id}`, {
          concepto: `${CONCEPTO}-2`,
          movimiento: 4321.98,
        })
        .expect(200);
      await a.get(`/movimientos/${id}`).expect(200);
      await a.get('/movimientos?page=1&limit=10').expect(200);
      await a
        .post('/cuentas', {
          nombre: 'Cuenta-Reservada',
          saldo: 13579.24,
          moneda: 'ARS',
          tipo: 'Efectivo',
          descripcion: DESCRIPCION,
        })
        .expect(201);
      await a.get('/cuentas?page=1&limit=10').expect(200);
      await a
        .post('/categorias', {
          nombre: 'Categoria-Reservada',
          tipo: 'Egreso',
          descripcion: DESCRIPCION,
        })
        .expect(201);
      await a.get('/categorias?page=1&limit=10').expect(200);
      await a
        .put(`/usuarios/${a.id}`, {})
        .set('X-Client-Data', cabecera)
        .expect(200);
      await a.delete(`/movimientos/${id}`).expect(200);
      await b.get(`/movimientos/${id}`).expect(404);
      await a
        .post('/movimientos', { concepto: CONCEPTO, movimiento: 777.77 })
        .expect(400);
      await http().get('/movimientos').set('Authorization', `Bearer ${jwt}`);

      const texto = salida();
      expect(texto).toContain('evento=movimiento_creado');
      expect(texto).toContain('evento=cuenta_creada');
      expect(texto).toContain('evento=categoria_creada');
      expect(texto).toContain('evento=usuario_actualizado');
      for (const secreto of [
        CONCEPTO,
        DESCRIPCION,
        'Cuenta-Reservada',
        'Categoria-Reservada',
        'Nombre-Reservado-ABC',
        clave,
        String(MONTO),
        '98765',
        '4321',
        '13579',
        '777.77',
        jwt,
        cabecera,
        cabecera.split('.')[0],
        a.email,
      ]) {
        expect(texto).not.toContain(secreto);
      }
      expect(texto).not.toMatch(/Bearer|authorization|x-client-data/i);
    });
  });
});
