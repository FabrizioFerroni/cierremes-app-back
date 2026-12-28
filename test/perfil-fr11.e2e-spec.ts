import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearPersona } from './support/app';

// FR-11 Perfil y preferencias: API HTTP (e2e). AC-11.1 a AC-11.6.
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// Rutas nuevas: fallan con 404 hasta implementarlas.
//   GET    /perfil -> 200 { data: { nombre, apellido, email, pais, monedaBase, zonaHoraria,
//                                   formatoFecha, diaInicioMes } }
//          Solo el dueño del token. Sin password, token ni campos internos.
//   PUT    /perfil { nombre?, apellido?, pais?, moneda_base?, zona_horaria?, formato_fecha?,
//                    dia_inicio_mes? } -> 200 { data: mensaje }; 400 si el cuerpo es inválido
//          (incluye campos desconocidos como usuario_id).
//   DELETE /perfil { confirmacion: 'ELIMINAR' } -> 200 { data: mensaje }; 400 sin confirmación
//          exacta. Eliminación definitiva: la fila desaparece y el token deja de servir (401).
//   Sugerencia de moneda (AC-11.6): reutiliza GET /multimoneda/moneda-base-propuesta?pais=
//          (FR-10). Sin país detectable -> ARS; España (ES) -> EUR.
// Existente: GET /consolidado?mes=, GET /movimientos?limit=, POST /movimientos.
// Excluido (FR-12, issue #31): cambio de contraseña, cerrar sesión en todos los dispositivos,
// onboarding de primera cuenta.

const MES = '2026-06-01';
const FECHA = '2026-06-03';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

describe('FR-11 Perfil y preferencias (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const nuevaPersona = async () => {
    const p = await crearPersona(app, db);
    await db.query('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  // DELETE con cuerpo: el helper del soporte no envía body, así que se firma el mismo token.
  const borrarPerfil = (p: Persona, cuerpo: Record<string, unknown>) => {
    const token = new JwtService().sign(
      { id: p.id, email: p.email },
      { secret: process.env.SECRET_JWT, expiresIn: '5m' },
    );
    return request(app.getHttpServer())
      .delete('/perfil')
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  };

  const cuentaEn = async (p: Persona, moneda: string) => {
    const cuenta = await db.getRepository('CuentaEntity').save({
      nombre: `Cuenta ${moneda} ${randomUUID()}`,
      moneda,
      saldoInicial: 0,
      saldo: 0,
      usuario: { id: p.id },
    });
    return cuenta.id as string;
  };

  const movimientoEn = async (
    p: Persona,
    cuentaId: string,
    fecha: string,
    concepto: string,
    moneda?: string,
  ) => {
    const res = await p.post('/movimientos', {
      tipo: 'Egreso',
      estado: 1,
      fecha,
      concepto,
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: cuentaId,
      ...(moneda ? { moneda } : {}),
    });
    expect(res.status).toBe(201);
  };

  const fechaDe = async (p: Persona, concepto: string) => {
    const res = await p.get('/movimientos?limit=50');
    expect(res.status).toBe(200);
    const fila = (
      res.body.data.movimientos as Array<Record<string, unknown>>
    ).find((m) => m.concepto === concepto);
    return fila?.fecha;
  };

  describe('Zona horaria (AC-11.1)', () => {
    it('por defecto usa America/Argentina/Buenos_Aires', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/perfil');
      expect(res.status).toBe(200);
      expect(res.body.data.zonaHoraria).toBe('America/Argentina/Buenos_Aires');
    });

    it('guardar otra zona responde mensaje en data y se refleja en el perfil', async () => {
      const p = await nuevaPersona();
      const res = await p.put('/perfil', { zona_horaria: 'Europe/Madrid' });
      expect(res.status).toBe(200);
      expect(typeof res.body.data).toBe('string');
      const perfil = await p.get('/perfil');
      expect(perfil.body.data.zonaHoraria).toBe('Europe/Madrid');
    });

    it('cambiar la zona no mueve la fecha de los movimientos', async () => {
      const p = await nuevaPersona();
      const cuenta = await cuentaEn(p, 'ARS');
      await movimientoEn(p, cuenta, FECHA, 'cambio-zona');
      const antes = await fechaDe(p, 'cambio-zona');

      await p.put('/perfil', { zona_horaria: 'Asia/Tokyo' }).expect(200);
      await p.put('/perfil', { zona_horaria: 'Pacific/Auckland' }).expect(200);

      expect(antes).toBe(FECHA);
      expect(await fechaDe(p, 'cambio-zona')).toBe(FECHA);
    });

    it('una zona que no es IANA responde 400', async () => {
      const p = await nuevaPersona();
      await p.put('/perfil', { zona_horaria: 'Europe/Madrid' }).expect(200);
      const res = await p.put('/perfil', { zona_horaria: 'Mars/Olympus' });
      expect(res.status).toBe(400);
    });
  });

  describe('Moneda base (AC-11.2)', () => {
    it('cambiar la moneda base se refleja en el perfil y en el consolidado', async () => {
      const p = await nuevaPersona();
      const res = await p.put('/perfil', { moneda_base: 'EUR' });
      expect(res.status).toBe(200);

      const perfil = await p.get('/perfil');
      expect(perfil.body.data.monedaBase).toBe('EUR');

      const consolidado = await p.get(`/consolidado?mes=${MES}`);
      expect(consolidado.status).toBe(200);
      expect(consolidado.body.data.monedaBase).toBe('EUR');
    });

    it('el cambio no se bloquea aunque haya movimientos sin tipo de cambio: quedan pendientes', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await movimientoEn(p, usd, FECHA, 'sin-tc', 'USD');

      const res = await p.put('/perfil', { moneda_base: 'EUR' });
      expect(res.status).toBe(200);

      const consolidado = await p.get(`/consolidado?mes=${MES}`);
      expect(consolidado.body.data.pendientes).toBeGreaterThan(0);
    });

    it('una moneda base con formato inválido responde 400', async () => {
      const p = await nuevaPersona();
      await p.put('/perfil', { moneda_base: 'EUR' }).expect(200);
      expect((await p.put('/perfil', { moneda_base: 'eur' })).status).toBe(400);
      expect((await p.put('/perfil', { moneda_base: 'EURO' })).status).toBe(
        400,
      );
    });
  });

  describe('Eliminar cuenta (AC-11.3)', () => {
    it('sin confirmación responde 400 y no borra nada', async () => {
      const p = await nuevaPersona();
      expect((await p.get('/perfil')).status).toBe(200);
      const res = await borrarPerfil(p, {});
      expect(res.status).toBe(400);
      expect((await p.get('/perfil')).status).toBe(200);
    });

    it.each(['eliminar', 'BORRAR', 'ELIMINAR '])(
      'con la confirmación %p responde 400 y no borra',
      async (texto) => {
        const p = await nuevaPersona();
        const res = await borrarPerfil(p, { confirmacion: texto });
        expect(res.status).toBe(400);
        expect((await p.get('/perfil')).status).toBe(200);
      },
    );

    it('con "ELIMINAR" borra la cuenta, cierra la sesión y la fila desaparece', async () => {
      const p = await nuevaPersona();
      const res = await borrarPerfil(p, { confirmacion: 'ELIMINAR' });
      expect(res.status).toBe(200);
      expect(typeof res.body.data).toBe('string');

      const sesion = await p.get('/perfil');
      expect(sesion.status).toBe(401);

      const filas = await db.query(
        'SELECT COUNT(*)::int AS total FROM usuarios WHERE id = $1',
        [p.id],
      );
      expect(filas[0].total).toBe(0);
    });
  });

  describe('Privacidad del perfil (AC-11.4)', () => {
    it('no se puede leer el perfil de otro usuario por id', async () => {
      const ana = await nuevaPersona();
      const bruno = await nuevaPersona();
      // Control positivo: el propio perfil existe por la ruta nueva.
      expect((await ana.get('/perfil')).status).toBe(200);
      const res = await ana.get(`/usuarios/${bruno.id}`);
      expect(res.status).toBe(404);
    });

    it('GET /perfil ignora un usuario_id ajeno y devuelve solo el propio', async () => {
      const ana = await nuevaPersona();
      const bruno = await nuevaPersona();
      const res = await ana.get(`/perfil?usuario_id=${bruno.id}`);
      expect(res.status).toBe(200);
      expect(res.body.data.email).toBe(ana.email);
      expect(JSON.stringify(res.body)).not.toContain(bruno.email);
    });

    it('el perfil no expone password, token ni ids internos ajenos', async () => {
      const ana = await nuevaPersona();
      const res = await ana.get('/perfil');
      // Control positivo: sin esto la prueba pasaría con un 404 sin cuerpo.
      expect(res.status).toBe(200);
      const texto = JSON.stringify(res.body);
      expect(texto).not.toMatch(/password|token|hash-secreto|expiration/i);
    });

    it('PUT /perfil no permite cambiar el dueño con usuario_id', async () => {
      const ana = await nuevaPersona();
      const bruno = await nuevaPersona();
      const res = await ana.put('/perfil', { usuario_id: bruno.id });
      expect(res.status).toBe(400);
    });

    it('editar el perfil no toca el perfil de otro usuario', async () => {
      const ana = await nuevaPersona();
      const bruno = await nuevaPersona();
      await ana
        .put('/perfil', { nombre: 'Ana Cambiada', dia_inicio_mes: 9 })
        .expect(200);
      const perfilBruno = await bruno.get('/perfil');
      expect(perfilBruno.body.data.nombre).toBe('Ana');
      expect(perfilBruno.body.data.diaInicioMes).toBe(1);
    });
  });

  describe('Día de inicio de mes (AC-11.5)', () => {
    it('cambiar de día 1 a día 5 guarda la preferencia', async () => {
      const p = await nuevaPersona();
      expect((await p.put('/perfil', { dia_inicio_mes: 5 })).status).toBe(200);
      const perfil = await p.get('/perfil');
      expect(perfil.body.data.diaInicioMes).toBe(5);
    });

    it('cambiar el día de inicio no mueve la fecha de los movimientos', async () => {
      const p = await nuevaPersona();
      const cuenta = await cuentaEn(p, 'ARS');
      await movimientoEn(p, cuenta, FECHA, 'cambio-dia');

      await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);

      expect(await fechaDe(p, 'cambio-dia')).toBe(FECHA);
    });

    it.each([0, 29, 31])('el día de inicio %i responde 400', async (dia) => {
      const p = await nuevaPersona();
      await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);
      expect((await p.put('/perfil', { dia_inicio_mes: dia })).status).toBe(
        400,
      );
      expect((await p.get('/perfil')).body.data.diaInicioMes).toBe(5);
    });

    it('el formato de fecha acepta solo DD/MM/YYYY, MM/DD/YYYY o YYYY-MM-DD', async () => {
      const p = await nuevaPersona();
      expect(
        (await p.put('/perfil', { formato_fecha: 'YYYY-MM-DD' })).status,
      ).toBe(200);
      expect(
        (await p.put('/perfil', { formato_fecha: 'DD-MM-YYYY' })).status,
      ).toBe(400);
      const perfil = await p.get('/perfil');
      expect(perfil.body.data.formatoFecha).toBe('YYYY-MM-DD');
    });
  });

  describe('Sugerencia de moneda base (AC-11.6)', () => {
    it('sin país detectable propone ARS', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ monedaBase: 'ARS', origen: 'defecto' });
    });

    it('si el país es España propone EUR', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta?pais=ES');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ monedaBase: 'EUR', origen: 'pais' });
    });

    it('la propuesta no guarda nada: el perfil sigue con ARS', async () => {
      const p = await nuevaPersona();
      await p.get('/multimoneda/moneda-base-propuesta?pais=ES').expect(200);
      const perfil = await p.get('/perfil');
      expect(perfil.body.data.monedaBase).toBe('ARS');
    });

    it('la propuesta se puede cambiar antes de guardar: se guarda lo que elige el usuario', async () => {
      const p = await nuevaPersona();
      const propuesta = await p.get(
        '/multimoneda/moneda-base-propuesta?pais=ES',
      );
      expect(propuesta.body.data.monedaBase).toBe('EUR');

      await p.put('/perfil', { moneda_base: 'USD' }).expect(200);
      const perfil = await p.get('/perfil');
      expect(perfil.body.data.monedaBase).toBe('USD');
    });
  });
});
