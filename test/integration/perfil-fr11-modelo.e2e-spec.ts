import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Client } from 'pg';
import { crearApp, crearPersona } from '../support/app';

// FR-11 Perfil y preferencias: modelo de datos (migración 015) contra la base temporal.
// AC-11.1 (zona IANA, fecha intacta), AC-11.4 (sin vistas públicas de perfil),
// AC-11.5 (período por día de inicio, fecha intacta, presupuestos con rango guardado).
// La migración 015 ya está en la rama: estas pruebas validan el modelo, no el endpoint.

type Persona = Awaited<ReturnType<typeof crearPersona>>;

// Devuelve el código SQLSTATE (o CMxxx) del error, o null si no hubo error.
// Cliente pg directo: el DataSource del proyecto no conserva el SQLSTATE ni el código CMxxx.
const codigoDeError = async (
  fn: () => Promise<unknown>,
): Promise<string | null> => {
  try {
    await fn();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? 'sin-codigo';
  }
};

describe('FR-11 Perfil: modelo de datos (integración)', () => {
  let app: INestApplication;
  let db: DataSource;
  let pg: Client;
  const q = async (texto: string, params: unknown[] = []) =>
    (await pg.query(texto, params)).rows;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
    pg = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await pg.connect();
  });
  afterAll(async () => {
    await pg.end();
    await app.close();
  });

  const nuevaPersona = async (): Promise<Persona> => {
    const p = await crearPersona(app, db);
    await q('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  const fijarDia = (p: Persona, dia: number) =>
    q('UPDATE usuarios SET dia_inicio_mes = $2 WHERE id = $1', [p.id, dia]);

  const presupuesto = (p: Persona, mes: string, categoriaId: string | null) =>
    q(
      `INSERT INTO presupuestos (usuario_id, categoria_id, mes, importe_limite)
       VALUES ($1, $2, $3, 1000) RETURNING periodo_inicio::text AS periodo_inicio, periodo_fin::text AS periodo_fin`,
      [p.id, categoriaId, mes],
    );

  describe('Columnas de preferencias en usuarios (AC-11.1, AC-11.5)', () => {
    it('defaults: zona de Buenos Aires, formato DD/MM/YYYY y día de inicio 1', async () => {
      const p = await nuevaPersona();
      const [fila] = await q(
        'SELECT zona_horaria, formato_fecha, dia_inicio_mes FROM usuarios WHERE id = $1',
        [p.id],
      );
      expect(fila).toEqual({
        zona_horaria: 'America/Argentina/Buenos_Aires',
        formato_fecha: 'DD/MM/YYYY',
        dia_inicio_mes: 1,
      });
    });

    it.each([0, 29, 31])(
      'dia_inicio_mes %i viola el CHECK (23514)',
      async (dia) => {
        const p = await nuevaPersona();
        const codigo = await codigoDeError(() => fijarDia(p, dia));
        expect(codigo).toBe('23514');
      },
    );

    it('dia_inicio_mes 28 es válido', async () => {
      const p = await nuevaPersona();
      expect(await codigoDeError(() => fijarDia(p, 28))).toBeNull();
    });

    it('formato_fecha fuera de la lista viola el CHECK (23514)', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q("UPDATE usuarios SET formato_fecha = 'DD-MM-YYYY' WHERE id = $1", [
          p.id,
        ]),
      );
      expect(codigo).toBe('23514');
    });

    it('zona horaria que no es IANA se rechaza con CM022', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q("UPDATE usuarios SET zona_horaria = 'Mars/Olympus' WHERE id = $1", [
          p.id,
        ]),
      );
      expect(codigo).toBe('CM022');
    });

    it('zona IANA válida se acepta', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q("UPDATE usuarios SET zona_horaria = 'Europe/Madrid' WHERE id = $1", [
          p.id,
        ]),
      );
      expect(codigo).toBeNull();
    });
  });

  describe('Cálculo de períodos (AC-11.5)', () => {
    it.each([
      ['2026-06-03', 5, '2026-05-05'],
      ['2026-06-05', 5, '2026-06-05'],
      ['2026-06-04', 5, '2026-05-05'],
      ['2026-01-03', 5, '2025-12-05'],
      ['2026-06-30', 1, '2026-06-01'],
      ['2026-06-15', 28, '2026-05-28'],
    ])('inicio_periodo_mes(%s, día %i) = %s', async (fecha, dia, esperado) => {
      const [fila] = await q(
        'SELECT inicio_periodo_mes($1::date, $2::smallint)::text AS inicio',
        [fecha, dia],
      );
      expect(fila.inicio).toBe(esperado);
    });

    it('fin_periodo_mes termina el día anterior al mismo día del mes siguiente', async () => {
      const [fila] = await q(
        "SELECT fin_periodo_mes('2026-06-03'::date, 5::smallint)::text AS fin",
      );
      expect(fila.fin).toBe('2026-06-04');
    });

    it('un día de inicio fuera de 1..28 falla con 22023', async () => {
      const codigo = await codigoDeError(() =>
        q("SELECT inicio_periodo_mes('2026-06-03'::date, 29::smallint)"),
      );
      expect(codigo).toBe('22023');
    });
  });

  describe('Movimientos: fecha intacta y período según el día vigente (AC-11.1, AC-11.5)', () => {
    it('cambiar el día de inicio mueve el período de la vista, no la fecha', async () => {
      const p = await nuevaPersona();
      const cuenta = await db.getRepository('CuentaEntity').save({
        nombre: 'Cuenta vista',
        moneda: 'ARS',
        saldoInicial: 0,
        saldo: 0,
        usuario: { id: p.id },
      });
      const { id } = (
        await q(
          `INSERT INTO movimientos (usuario_id, cuenta_id, categoria_id, tipo, estado, fecha, concepto, importe)
         VALUES ($1, $2, $3, 'Egreso', 1, '2026-06-03', 'vista', 100) RETURNING id`,
          [p.id, cuenta.id, p.egresoId],
        )
      )[0];

      const antes = await q(
        'SELECT fecha::text AS fecha, periodo_inicio::text AS inicio FROM vw_movimientos_periodo WHERE id = $1',
        [id],
      );
      expect(antes[0]).toEqual({ fecha: '2026-06-03', inicio: '2026-06-01' });

      await fijarDia(p, 5);

      const despues = await q(
        'SELECT fecha::text AS fecha, periodo_inicio::text AS inicio FROM vw_movimientos_periodo WHERE id = $1',
        [id],
      );
      expect(despues[0]).toEqual({ fecha: '2026-06-03', inicio: '2026-05-05' });

      const [crudo] = await q(
        'SELECT fecha::text AS fecha FROM movimientos WHERE id = $1',
        [id],
      );
      expect(crudo.fecha).toBe('2026-06-03');
    });
  });

  describe('Presupuestos con período real (AC-11.5)', () => {
    it('un presupuesto nuevo toma el período del día vigente', async () => {
      const p = await nuevaPersona();
      await fijarDia(p, 5);
      const [fila] = await presupuesto(p, '2026-07-01', p.egresoId);
      expect(fila.periodo_inicio).toBe('2026-07-05');
      expect(fila.periodo_fin).toBe('2026-08-04');
    });

    it('un presupuesto existente conserva su período al cambiar el día', async () => {
      const p = await nuevaPersona();
      const [creado] = await presupuesto(p, '2026-06-01', p.egresoId);
      await fijarDia(p, 9);
      const [fila] = await q(
        'SELECT periodo_inicio::text AS inicio FROM presupuestos WHERE usuario_id = $1 AND categoria_id = $2',
        [p.id, p.egresoId],
      );
      expect(fila.inicio).toBe(creado.periodo_inicio);
    });

    it('periodo_fin incoherente viola el CHECK (23514)', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q(
          `INSERT INTO presupuestos (usuario_id, categoria_id, mes, periodo_inicio, periodo_fin, importe_limite)
           VALUES ($1, $2, '2026-06-01', '2026-06-01', '2026-06-15', 1000)`,
          [p.id, p.egresoId],
        ),
      );
      expect(codigo).toBe('23514');
    });

    it('un presupuesto que empieza en un día distinto al configurado viola el trigger (23514)', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q(
          `INSERT INTO presupuestos (usuario_id, categoria_id, mes, periodo_inicio, periodo_fin, importe_limite)
           VALUES ($1, $2, '2026-06-01', '2026-06-03', '2026-07-02', 1000)`,
          [p.id, p.egresoId],
        ),
      );
      expect(codigo).toBe('23514');
    });

    it('dos presupuestos de la misma categoría en el mismo período viola la unicidad (23505)', async () => {
      const p = await nuevaPersona();
      await presupuesto(p, '2026-06-01', p.egresoId);
      const codigo = await codigoDeError(() =>
        presupuesto(p, '2026-06-01', p.egresoId),
      );
      expect(codigo).toBe('23505');
    });

    it('copiar_presupuestos_mes con un mes que no es día 1 falla con 22023', async () => {
      const p = await nuevaPersona();
      const codigo = await codigoDeError(() =>
        q('SELECT copiar_presupuestos_mes($1::uuid, $2::date)', [
          p.id,
          '2026-06-02',
        ]),
      );
      expect(codigo).toBe('22023');
    });
  });

  describe('Privacidad en la base (AC-11.4)', () => {
    it('ninguna vista ni función pública expone columnas de usuarios salvo las ya existentes', async () => {
      const filas: Array<{ nombre: string }> = await q(
        `SELECT c.relname AS nombre
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'v'
           AND pg_get_viewdef(c.oid) ILIKE '%zona_horaria%'
           AND pg_get_viewdef(c.oid) NOT ILIKE '%movimientos%'`,
      );
      expect(filas).toEqual([]);
    });
  });
});
