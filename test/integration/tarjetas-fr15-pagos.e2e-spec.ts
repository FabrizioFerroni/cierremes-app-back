import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

// FR-15.3 (issue #73, sub-issue de #41): pago del resumen de la tarjeta.
// TDD: estos tests deben fallar hasta que exista la implementación.
//
// Decisiones confirmadas por Fabrizio (no cambiar):
//  - El pago es un movimiento nuevo de tipo 'pago_tarjeta' (no una transferencia).
//    Baja el saldo de la cuenta de origen y la deuda de la tarjeta, y queda
//    fuera de los egresos del mes.
//  - Pago en USD desde cuenta ARS: tipo_cambio lo ingresa el usuario.
//  - Cada pago (total o parcial) es un registro propio en pagos_tarjeta.
//
// Contrato aprobado:
//  - POST /tarjetas/:tarjetaId/resumenes/:resumenId/pagos
//    body { cuenta_origen_id, importe, moneda, tipo_cambio?, fecha }
//    tipo_cambio solo si la cuenta es ARS y el pago es USD.
//    Respuesta 201 con mensaje de texto en data (sin el registro).
//  - Lectura: campos de resumenes_tarjeta (saldo_anterior, pagos_ars, estado)
//    y de vw_deuda_tarjeta (deuda, disponible).
//  - Egresos del mes: movimientos tipo 'Egreso' sin transferencia (excluye
//    'pago_tarjeta' y transferencias).
//
// Supuestos a confirmar: el código HTTP de rechazo por moneda sin conversión
// es 400; la migración 023 (tipo 'pago_tarjeta') todavía no existe, así que
// los tests de pago fallan también por eso.
const TIPO_TARJETA = 'Tarjeta de crédito';

describe('Tarjetas FR-15.3: pagos del resumen de la tarjeta', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(usuarioId: string, nombre: string) {
    const cuenta = await crearCuenta(db, usuarioId, 0);
    await db.query(
      'UPDATE cuentas SET tipo = $1, nombre = $2, limite_credito = $3 WHERE id = $4',
      [TIPO_TARJETA, nombre, 5000, cuenta.id],
    );
    return cuenta.id as string;
  }

  async function cargarResumen(
    usuarioId: string,
    tarjetaId: string,
    consumoArs: number,
  ) {
    const filas: { id: string }[] = await db.query(
      `INSERT INTO resumenes_tarjeta
         (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento,
          estado, consumos_ars, saldo_cierre_ars)
       VALUES ($1, $2, '2026-12-01', '2026-12-20', '2027-01-10',
               'cerrado', $3, $3)
       RETURNING id`,
      [usuarioId, tarjetaId, consumoArs],
    );
    return filas[0].id;
  }

  async function deudaArs(tarjetaId: string) {
    const filas: { deuda: string }[] = await db.query(
      `SELECT DT.deuda
         FROM vw_deuda_tarjeta AS DT
        WHERE DT.tarjeta_id = $1
          AND DT.moneda = 'ARS'`,
      [tarjetaId],
    );
    return Number(filas[0]?.deuda ?? 0);
  }

  async function egresosDelMes(usuarioId: string) {
    const filas: { total: string }[] = await db.query(
      `SELECT COALESCE(SUM(MO.importe), 0) AS total
         FROM movimientos AS MO
        WHERE MO.usuario_id = $1
          AND MO.tipo = 'Egreso'
          AND MO.transferencia_id IS NULL
          AND MO.estado = 1
          AND MO.deleted_at IS NULL
          AND MO.fecha >= '2026-12-01'
          AND MO.fecha < '2027-01-01'`,
      [usuarioId],
    );
    return Number(filas[0].total);
  }

  async function pagadoEnResumen(resumenId: string) {
    const filas: { pagos_ars: string }[] = await db.query(
      'SELECT pagos_ars FROM resumenes_tarjeta WHERE id = $1',
      [resumenId],
    );
    return Number(filas[0].pagos_ars);
  }

  it('AC-15.4: pagar el resumen desde cuenta bancaria baja el saldo bancario y la deuda, y no aumenta egresos del mes', async () => {
    const p = await crearPersona(app, db, 10000);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 pago total');
    const resumenId = await cargarResumen(p.id, tarjetaId, 1200);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra del resumen',
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1200,
        cantidad_cuotas: 1,
      })
      .expect(201);

    const saldoAntes = await saldoDe(db, p.cuentaId);
    const egresosAntes = await egresosDelMes(p.id);
    expect(await deudaArs(tarjetaId)).toBe(1200);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 1200,
        moneda: 'ARS',
        fecha: '2026-12-28',
      })
      .expect(201);

    expect(await saldoDe(db, p.cuentaId)).toBe(saldoAntes - 1200);
    expect(await deudaArs(tarjetaId)).toBe(0);
    expect(await egresosDelMes(p.id)).toBe(egresosAntes);
  });

  it('AC-15.5: pago parcial deja el remanente como deuda que el resumen siguiente muestra como saldo anterior', async () => {
    const p = await crearPersona(app, db, 10000);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 pago parcial');
    const resumenId = await cargarResumen(p.id, tarjetaId, 1200);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra para pago parcial',
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1200,
        cantidad_cuotas: 1,
      })
      .expect(201);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 1000,
        moneda: 'ARS',
        fecha: '2026-12-28',
      })
      .expect(201);

    // saldo_anterior del resumen siguiente = remanente de la deuda que el
    // cálculo existente devuelve (vw_deuda_tarjeta) para el período siguiente
    // (fn_periodo_resumen_tarjeta). Sin ruta nueva.
    const periodoSiguiente: { periodo: string }[] = await db.query(
      `SELECT TO_CHAR(fn_periodo_resumen_tarjeta($1, '2027-01-05'), 'YYYY-MM-DD') AS periodo`,
      [tarjetaId],
    );
    expect(periodoSiguiente[0].periodo).toBe('2027-01-01');
    expect(await deudaArs(tarjetaId)).toBe(200);
    expect(await pagadoEnResumen(resumenId)).toBe(1000);
  });

  it('AC-15.9: el total de egresos del mes no cambia al pagar la tarjeta', async () => {
    const p = await crearPersona(app, db, 10000);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 egresos mes');
    const resumenId = await cargarResumen(p.id, tarjetaId, 800);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra del mes',
        fecha: '2026-12-05',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 800,
        cantidad_cuotas: 1,
      })
      .expect(201);

    const egresosAntes = await egresosDelMes(p.id);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 800,
        moneda: 'ARS',
        fecha: '2026-12-28',
      })
      .expect(201);

    expect(await egresosDelMes(p.id)).toBe(egresosAntes);
  });

  it('AC-15.14: pagar 100 USD desde cuenta ARS con TC 1.200 registra 120.000 ARS', async () => {
    const p = await crearPersona(app, db, 500000);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 pago USD TC');
    const resumenId = await cargarResumen(p.id, tarjetaId, 120000);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra para pago en USD con TC',
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 120000,
        cantidad_cuotas: 1,
      })
      .expect(201);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 100,
        moneda: 'USD',
        tipo_cambio: 1200,
        fecha: '2026-12-28',
      })
      .expect(201);

    expect(await pagadoEnResumen(resumenId)).toBe(120000);
    expect(await deudaArs(tarjetaId)).toBe(0);
  });

  it('AC-15.14: pagar en USD sin conversión exige cuenta origen en USD', async () => {
    const p = await crearPersona(app, db, 500000);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 pago USD sin TC');
    const resumenId = await cargarResumen(p.id, tarjetaId, 120000);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 100,
        moneda: 'USD',
        fecha: '2026-12-28',
      })
      .expect(400);

    expect(await pagadoEnResumen(resumenId)).toBe(0);
  });

  it('AC-15.14: pagar en USD desde cuenta USD sin conversión se registra en USD', async () => {
    const p = await crearPersona(app, db, 500000);
    await db.query("UPDATE cuentas SET moneda = 'USD' WHERE id = $1", [
      p.cuentaId,
    ]);
    const tarjetaId = await crearTarjeta(p.id, 'FR15 pago USD cuenta USD');
    const resumenId = await cargarResumen(p.id, tarjetaId, 120000);

    await p
      .post(`/tarjetas/${tarjetaId}/resumenes/${resumenId}/pagos`, {
        cuenta_origen_id: p.cuentaId,
        importe: 100,
        moneda: 'USD',
        fecha: '2026-12-28',
      })
      .expect(201);

    const filas: { pagos_usd: string }[] = await db.query(
      'SELECT pagos_usd FROM resumenes_tarjeta WHERE id = $1',
      [resumenId],
    );
    expect(Number(filas[0].pagos_usd)).toBe(100);
  });
});
