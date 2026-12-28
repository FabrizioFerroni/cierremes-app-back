import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Client } from 'pg';
import { crearApp, crearPersona } from '../support/app';

// FR-10 Multimoneda: reglas del modelo en la base (migración 014).
// Columnas nuevas, tipos_cambio, trigger CM020 (moneda de cuenta), CM021 (TC),
// CHECK de TC, transferencias con importes distintos y vistas de consolidación.
// Corre contra la base temporal cierremes_test.

const FECHA = '2026-06-10';
const FECHA_TC = '2026-06-05';

type Fila = Record<string, unknown>;
type Persona = Awaited<ReturnType<typeof crearPersona>>;

describe('FR-10 Multimoneda: modelo en base (integración)', () => {
  let app: INestApplication;
  let db: DataSource;
  // Cliente pg directo: el DataSource del proyecto no conserva el SQLSTATE ni el código CMxxx.
  let pg: Client;
  const q = async (texto: string, params: unknown[] = []) =>
    (await pg.query<Fila>(texto, params)).rows;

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

  const cuentaEn = async (usuarioId: string, moneda: string) => {
    const cuenta = await db.getRepository('CuentaEntity').save({
      nombre: `Cuenta ${moneda} ${crypto.randomUUID()}`,
      moneda,
      saldoInicial: 0,
      saldo: 0,
      usuario: { id: usuarioId },
    });
    return cuenta.id as string;
  };

  const usuarioMonedaBase = async (usuarioId: string) => {
    const [fila] = await q('SELECT moneda_base FROM usuarios WHERE id = $1', [
      usuarioId,
    ]);
    return fila.moneda_base as string;
  };

  /** Inserta un gasto. moneda null: el trigger la completa desde la cuenta. */
  const gasto = async (
    p: Persona,
    datos: {
      cuentaId: string;
      importe: number;
      moneda?: string | null;
      tipoCambio?: number | null;
      fechaTc?: string | null;
      monedaBaseTc?: string | null;
      origenTc?: 'manual' | 'tabla' | null;
      concepto?: string;
    },
  ) => {
    const [fila] = await q(
      `INSERT INTO movimientos
         (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
          estado, moneda, tipo_cambio, fecha_tipo_cambio, moneda_base_tc,
          tipo_cambio_origen)
       VALUES ($1, $2, $3, 'Egreso', $4, $5, $6, 1, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        p.id,
        datos.cuentaId,
        p.egresoId,
        datos.concepto ?? 'Gasto FR-10',
        datos.importe,
        FECHA,
        datos.moneda ?? null,
        datos.tipoCambio ?? null,
        datos.fechaTc ?? null,
        datos.monedaBaseTc ?? null,
        datos.origenTc ?? null,
      ],
    );
    return fila.id as string;
  };

  const vistaMovimiento = async (id: string) => {
    const [fila] = await q(
      `SELECT moneda, tc_aplicado, estado_conversion, importe_base, moneda_base
         FROM vw_movimientos_consolidado WHERE id = $1`,
      [id],
    );
    return fila;
  };

  /** Dos patas en una transacción: el trigger diferido de grupo valida al COMMIT. */
  const transferencia = async (
    p: Persona,
    datos: {
      origen: string;
      destino: string;
      importeOrigen: number;
      importeDestino: number;
      tcOrigen?: number | null;
      tcDestino?: number | null;
    },
  ) => {
    const grupo = crypto.randomUUID();
    const categoriaEgreso = await q(
      `SELECT id FROM categorias WHERE usuario_id = $1 AND clave_sistema = 'transferencia_interna' AND tipo = 'Egreso'`,
      [p.id],
    );
    const categoriaIngreso = await q(
      `SELECT id FROM categorias WHERE usuario_id = $1 AND clave_sistema = 'transferencia_interna' AND tipo = 'Ingreso'`,
      [p.id],
    );
    await pg.query('BEGIN');
    try {
      await pg.query(
        `INSERT INTO movimientos
           (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
            estado, transferencia_tipo, transferencia_id, tipo_cambio,
            fecha_tipo_cambio, moneda_base_tc, tipo_cambio_origen)
         VALUES ($1, $2, $3, 'Egreso', 'Transferencia FR-10', $4, $5, 1,
                 'interna', $6, $7, $8, $9, $10)`,
        [
          p.id,
          datos.origen,
          categoriaEgreso[0].id,
          datos.importeOrigen,
          FECHA,
          grupo,
          datos.tcOrigen ?? null,
          datos.tcOrigen ? FECHA : null,
          datos.tcOrigen ? 'ARS' : null,
          datos.tcOrigen ? 'manual' : null,
        ],
      );
      await pg.query(
        `INSERT INTO movimientos
           (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
            estado, transferencia_tipo, transferencia_id, tipo_cambio,
            fecha_tipo_cambio, moneda_base_tc, tipo_cambio_origen)
         VALUES ($1, $2, $3, 'Ingreso', 'Transferencia FR-10', $4, $5, 1,
                 'interna', $6, $7, $8, $9, $10)`,
        [
          p.id,
          datos.destino,
          categoriaIngreso[0].id,
          datos.importeDestino,
          FECHA,
          grupo,
          datos.tcDestino ?? null,
          datos.tcDestino ? FECHA : null,
          datos.tcDestino ? 'ARS' : null,
          datos.tcDestino ? 'manual' : null,
        ],
      );
      await pg.query('COMMIT');
    } catch (error) {
      await pg.query('ROLLBACK');
      throw error;
    }
    return grupo;
  };

  describe('Moneda base y tabla de tipos de cambio (AC-10.5)', () => {
    it('un usuario nuevo queda con moneda base ARS por defecto', async () => {
      const p = await nuevaPersona();
      expect(await usuarioMonedaBase(p.id)).toBe('ARS');
    });

    it('moneda_base rechaza un código que no es ISO de 3 letras mayúsculas', async () => {
      const p = await nuevaPersona();
      await expect(
        q(`UPDATE usuarios SET moneda_base = 'ars' WHERE id = $1`, [p.id]),
      ).rejects.toMatchObject({ code: '23514' });
    });

    it('tipos_cambio acepta un valor y rechaza un duplicado del mismo par y fecha (23505)', async () => {
      const p = await nuevaPersona();
      await q(
        `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
         VALUES ($1, 'USD', 'ARS', $2, 1000)`,
        [p.id, FECHA_TC],
      );
      await expect(
        q(
          `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
           VALUES ($1, 'USD', 'ARS', $2, 1100)`,
          [p.id, FECHA_TC],
        ),
      ).rejects.toMatchObject({ code: '23505' });
    });

    it('tipos_cambio rechaza monedas iguales y valor cero (23514)', async () => {
      const p = await nuevaPersona();
      await expect(
        q(
          `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
           VALUES ($1, 'ARS', 'ARS', $2, 1)`,
          [p.id, FECHA_TC],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        q(
          `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
           VALUES ($1, 'USD', 'ARS', $2, 0)`,
          [p.id, FECHA_TC],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    });

    it('dos usuarios pueden tener el mismo par y fecha (aislamiento por usuario)', async () => {
      const a = await nuevaPersona();
      const b = await nuevaPersona();
      await q(
        `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
         VALUES ($1, 'USD', 'ARS', $2, 1000), ($3, 'USD', 'ARS', $2, 1200)`,
        [a.id, FECHA_TC, b.id],
      );
      const filas = await q(
        `SELECT valor FROM tipos_cambio WHERE moneda_origen = 'USD' AND fecha = $1
          ORDER BY valor`,
        [FECHA_TC],
      );
      expect(filas.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Moneda del movimiento y TC congelado (AC-10.1, AC-10.2)', () => {
    it('un gasto sin moneda explícita toma la moneda de su cuenta (trigger)', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, { cuentaId: usd, importe: 100, moneda: null });
      const [fila] = await q('SELECT moneda FROM movimientos WHERE id = $1', [
        id,
      ]);
      expect(fila.moneda).toBe('USD');
    });

    it('CM020: un movimiento con moneda distinta de la de su cuenta se rechaza', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      await expect(
        gasto(p, { cuentaId: usd, importe: 100, moneda: 'EUR' }),
      ).rejects.toMatchObject({ code: 'CM020' });
    });

    it('un bloque de TC incompleto se rechaza (23514)', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      await expect(
        gasto(p, { cuentaId: usd, importe: 100, tipoCambio: 1.1 }),
      ).rejects.toMatchObject({ code: '23514' });
    });

    it('CM021: un TC con moneda igual a moneda_base_tc se rechaza', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      await expect(
        gasto(p, {
          cuentaId: usd,
          importe: 100,
          tipoCambio: 1.1,
          fechaTc: FECHA_TC,
          monedaBaseTc: 'USD',
          origenTc: 'manual',
        }),
      ).rejects.toMatchObject({ code: 'CM021' });
    });

    it('CM021: un TC cotizado contra una base distinta de la vigente se rechaza', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      await expect(
        gasto(p, {
          cuentaId: usd,
          importe: 100,
          tipoCambio: 1.1,
          fechaTc: FECHA_TC,
          monedaBaseTc: 'EUR',
          origenTc: 'manual',
        }),
      ).rejects.toMatchObject({ code: 'CM021' });
    });

    it('AC-10.1: 100 USD con TC 1,1 contra ARS se consolidan en 110', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, {
        cuentaId: usd,
        importe: 100,
        tipoCambio: 1.1,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      const fila = await vistaMovimiento(id);
      expect(fila.moneda_base).toBe('ARS');
      expect(Number(fila.tc_aplicado)).toBe(1.1);
      expect(fila.estado_conversion).toBe('convertido');
      expect(Number(fila.importe_base)).toBe(110);
    });

    it('un movimiento en la moneda base queda no_requiere con importe_base igual al importe', async () => {
      const p = await nuevaPersona();
      const id = await gasto(p, { cuentaId: p.cuentaId, importe: 250 });
      const fila = await vistaMovimiento(id);
      expect(fila.estado_conversion).toBe('no_requiere');
      expect(Number(fila.importe_base)).toBe(250);
    });

    it('AC-10.6: un movimiento sin TC queda pendiente, con importe_base NULL y sin 1:1', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, { cuentaId: usd, importe: 50 });
      const fila = await vistaMovimiento(id);
      expect(fila.estado_conversion).toBe('pendiente');
      expect(fila.importe_base).toBeNull();
    });

    it('AC-10.2: cambiar el TC de un movimiento solo recalcula esa fila', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const uno = await gasto(p, {
        cuentaId: usd,
        importe: 100,
        tipoCambio: 1.1,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      const otro = await gasto(p, {
        cuentaId: usd,
        importe: 40,
        tipoCambio: 1.2,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      await q(`UPDATE movimientos SET tipo_cambio = 1.5 WHERE id = $1`, [uno]);
      expect(Number((await vistaMovimiento(uno)).importe_base)).toBe(150);
      expect(Number((await vistaMovimiento(otro)).importe_base)).toBe(48);
      const [original] = await q(
        'SELECT importe FROM movimientos WHERE id = $1',
        [uno],
      );
      expect(Number(original.importe)).toBe(100);
    });
  });

  describe('Cambio de moneda base (AC-10.7)', () => {
    it('cambiar la moneda base no toca importes, monedas ni TC guardados', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, {
        cuentaId: usd,
        importe: 100,
        tipoCambio: 1.5,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      await q(`UPDATE usuarios SET moneda_base = 'EUR' WHERE id = $1`, [p.id]);
      const [antes] = await q(
        'SELECT importe, moneda, tipo_cambio, moneda_base_tc FROM movimientos WHERE id = $1',
        [id],
      );
      expect(Number(antes.importe)).toBe(100);
      expect(antes.moneda).toBe('USD');
      expect(Number(antes.tipo_cambio)).toBe(1.5);
      expect(antes.moneda_base_tc).toBe('ARS');
    });

    it('con base EUR sin tabla USD→EUR el movimiento queda pendiente', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, {
        cuentaId: usd,
        importe: 100,
        tipoCambio: 1.5,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      await q(`UPDATE usuarios SET moneda_base = 'EUR' WHERE id = $1`, [p.id]);
      const fila = await vistaMovimiento(id);
      expect(fila.moneda_base).toBe('EUR');
      expect(fila.estado_conversion).toBe('pendiente');
      expect(fila.importe_base).toBeNull();
    });

    it('con tabla USD→EUR la base EUR consolida y volver a ARS reutiliza el TC guardado', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p.id, 'USD');
      const id = await gasto(p, {
        cuentaId: usd,
        importe: 100,
        tipoCambio: 1.5,
        fechaTc: FECHA_TC,
        monedaBaseTc: 'ARS',
        origenTc: 'manual',
      });
      await q(
        `INSERT INTO tipos_cambio (usuario_id, moneda_origen, moneda_destino, fecha, valor)
         VALUES ($1, 'USD', 'EUR', $2, 0.9)`,
        [p.id, FECHA],
      );
      await q(`UPDATE usuarios SET moneda_base = 'EUR' WHERE id = $1`, [p.id]);
      const enEur = await vistaMovimiento(id);
      expect(Number(enEur.importe_base)).toBe(90);
      expect(Number(enEur.tc_aplicado)).toBe(0.9);

      await q(`UPDATE usuarios SET moneda_base = 'ARS' WHERE id = $1`, [p.id]);
      expect(Number((await vistaMovimiento(id)).importe_base)).toBe(150);
    });
  });

  describe('Transferencias entre monedas (AC-10.3)', () => {
    it('monedas distintas admiten importes distintos en origen y destino', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p.id, 'EUR');
      const usd = await cuentaEn(p.id, 'USD');
      await expect(
        transferencia(p, {
          origen: eur,
          destino: usd,
          importeOrigen: 100,
          importeDestino: 108,
          tcOrigen: 1100,
        }),
      ).resolves.toEqual(expect.any(String));
    });

    it('CM011: monedas iguales con importes distintos se rechazan', async () => {
      const p = await nuevaPersona();
      const uno = await cuentaEn(p.id, 'USD');
      const otro = await cuentaEn(p.id, 'USD');
      await expect(
        transferencia(p, {
          origen: uno,
          destino: otro,
          importeOrigen: 100,
          importeDestino: 90,
        }),
      ).rejects.toMatchObject({ code: 'CM011' });
    });

    it('AC-10.3: EUR 100 (TC 1100) hacia USD 108 (TC 1000) da diferencia de cambio 2000 ARS', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p.id, 'EUR');
      const usd = await cuentaEn(p.id, 'USD');
      const grupo = await transferencia(p, {
        origen: eur,
        destino: usd,
        importeOrigen: 100,
        importeDestino: 108,
        tcOrigen: 1100,
        tcDestino: 1000,
      });
      const [fila] = await q(
        `SELECT valor_base_origen, valor_base_destino, diferencia_cambio, marca,
                estado_conversion
           FROM vw_transferencias_cambio WHERE transferencia_id = $1`,
        [grupo],
      );
      expect(Number(fila.valor_base_origen)).toBe(110000);
      expect(Number(fila.valor_base_destino)).toBe(108000);
      expect(Number(fila.diferencia_cambio)).toBe(2000);
      expect(fila.marca).toBe('diferencia_cambio');
      expect(fila.estado_conversion).toBe('convertido');
    });

    it('una pata sin TC deja la transferencia pendiente y sin diferencia de cambio', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p.id, 'EUR');
      const usd = await cuentaEn(p.id, 'USD');
      const grupo = await transferencia(p, {
        origen: eur,
        destino: usd,
        importeOrigen: 100,
        importeDestino: 108,
        tcOrigen: 1100,
      });
      const [fila] = await q(
        `SELECT diferencia_cambio, estado_conversion
           FROM vw_transferencias_cambio WHERE transferencia_id = $1`,
        [grupo],
      );
      expect(fila.diferencia_cambio).toBeNull();
      expect(fila.estado_conversion).toBe('pendiente');
    });
  });
});
