import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// FR-15.3 (issue #73, sub-issue de #41): resumen, pagos y deuda de la tarjeta.
// TDD: estos tests se escriben antes de la implementación.
//
// Alcance de este archivo: solo los criterios que no dependen del modelo de
// pago pendiente de decisión (ver el informe a Jensen): AC-15.6 y AC-15.7.
// AC-15.4, AC-15.5, AC-15.9 y AC-15.14 quedan fuera hasta confirmar si el pago
// es un movimiento nuevo 'pago_tarjeta' o sigue atado a una transferencia
// (pagos_tarjeta.transferencia_id NOT NULL en la migración 021).
//
// Contratos usados (ya existen en dev-v2):
//  - POST /tarjetas/:tarjetaId/compras (ver tarjetas-fr15-cuotas).
//  - tarjetas_calendario: una fila por tarjeta y mes (periodo = día 1).
//  - vw_cargos_tarjeta (periodo, fecha_vencimiento, tarjeta_id, moneda, importe).
//  - vw_deuda_tarjeta (deuda, limite_credito, disponible).
const TIPO_TARJETA = 'Tarjeta de crédito';

describe('Tarjetas FR-15.3: resumen y deuda de la tarjeta', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(
    cuentaId: string,
    nombre: string,
    limiteCredito: number | null,
  ) {
    await db.query(
      `UPDATE cuentas
          SET tipo = $1, nombre = $2, limite_credito = $3
        WHERE id = $4`,
      [TIPO_TARJETA, nombre, limiteCredito, cuentaId],
    );
    return cuentaId;
  }

  async function cargarCalendario(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
    cierre: string,
    vencimiento: string,
  ) {
    await db.query(
      `INSERT INTO tarjetas_calendario (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento)
       VALUES ($1, $2, $3, $4, $5)`,
      [usuarioId, tarjetaId, `${periodo}-01`, cierre, vencimiento],
    );
  }

  it('AC-15.6: cierre el día 20 y consumo del 21 entra en el resumen siguiente, que vence el día 10 del mes posterior al cierre', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 cierre 20', null);
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2026-12',
      '2026-12-20',
      '2027-01-10',
    );
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2027-01',
      '2027-01-20',
      '2027-02-10',
    );

    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Consumo del 21',
        fecha: '2026-12-21',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1000,
        cantidad_cuotas: 1,
      })
      .expect(201);

    const cargos: { periodo: string; fecha_vencimiento: string }[] =
      await db.query(
        `SELECT
           TO_CHAR(CT.periodo, 'YYYY-MM-DD') AS periodo,
           TO_CHAR(CT.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
           FROM vw_cargos_tarjeta AS CT
          WHERE CT.tarjeta_id = $1`,
        [tarjetaId],
      );

    expect(cargos).toHaveLength(1);
    expect(cargos[0].periodo).toBe('2027-01-01');
    expect(cargos[0].fecha_vencimiento).toBe('2027-02-10');
  });

  it('AC-15.6: consumo del 20 (día de cierre) entra en el resumen que cierra ese día y vence el 10 del mes siguiente', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(
      p.cuentaId,
      'FR15 cierre 20 día',
      null,
    );
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2026-12',
      '2026-12-20',
      '2027-01-10',
    );

    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Consumo del 20',
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1000,
        cantidad_cuotas: 1,
      })
      .expect(201);

    const filas: { periodo: string; fecha_vencimiento: string }[] =
      await db.query(
        `SELECT
           TO_CHAR(CT.periodo, 'YYYY-MM-DD') AS periodo,
           TO_CHAR(CT.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
           FROM vw_cargos_tarjeta AS CT
          WHERE CT.tarjeta_id = $1`,
        [tarjetaId],
      );

    expect(filas).toHaveLength(1);
    expect(filas[0].periodo).toBe('2026-12-01');
    expect(filas[0].fecha_vencimiento).toBe('2027-01-10');
  });

  it('AC-15.7: límite 5.000 y deuda 1.200 dan disponible 3.800', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 disponible', 5000);
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2026-12',
      '2026-12-20',
      '2027-01-10',
    );

    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra de 1200',
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1200,
        cantidad_cuotas: 1,
      })
      .expect(201);

    const [fila]: {
      deuda: string;
      limite_credito: string;
      disponible: string;
    }[] = await db.query(
      `SELECT
           DT.deuda,
           DT.limite_credito,
           DT.disponible
           FROM vw_deuda_tarjeta AS DT
          WHERE DT.tarjeta_id = $1
            AND DT.moneda = 'ARS'`,
      [tarjetaId],
    );

    expect(Number(fila.deuda)).toBe(1200);
    expect(Number(fila.limite_credito)).toBe(5000);
    expect(Number(fila.disponible)).toBe(3800);
  });
});
