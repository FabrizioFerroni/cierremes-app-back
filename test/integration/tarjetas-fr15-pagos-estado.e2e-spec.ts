import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';

// FR-15.3: reglas de la API de pagos que no cubren los tests de aceptación.
describe('Tarjetas FR-15.3: estado del resumen y validaciones del pago', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function preparar(consumo: number) {
    const p = await crearPersona(app, db, 10000);
    const cuenta = await crearCuenta(db, p.id, 0);
    await db.query(
      `UPDATE cuentas SET tipo = 'Tarjeta de crédito', nombre = 'FR15 estado', limite_credito = 5000 WHERE id = $1`,
      [cuenta.id],
    );
    const filas: { id: string }[] = await db.query(
      `INSERT INTO resumenes_tarjeta
         (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento,
          estado, consumos_ars, saldo_cierre_ars)
       VALUES ($1, $2, '2026-12-01', '2026-12-20', '2027-01-10',
               'cerrado', $3, $3)
       RETURNING id`,
      [p.id, cuenta.id, consumo],
    );
    return { p, tarjetaId: cuenta.id as string, resumenId: filas[0].id };
  }

  const ruta = (t: string, r: string) => `/tarjetas/${t}/resumenes/${r}/pagos`;

  it('pago parcial deja el resumen en parcial y el total lo pasa a pagado', async () => {
    const { p, tarjetaId, resumenId } = await preparar(1000);
    const base = {
      cuenta_origen_id: p.cuentaId,
      moneda: 'ARS',
      fecha: '2026-12-28',
    };
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, importe: 400 })
      .expect(201);
    let r: { estado: string }[] = await db.query(
      'SELECT estado FROM resumenes_tarjeta WHERE id = $1',
      [resumenId],
    );
    expect(r[0].estado).toBe('parcial');
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, importe: 600 })
      .expect(201);
    r = await db.query('SELECT estado FROM resumenes_tarjeta WHERE id = $1', [
      resumenId,
    ]);
    expect(r[0].estado).toBe('pagado');
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, importe: 1 })
      .expect(409);
  });

  it('rechaza fecha futura o previa al cierre, tipo de cambio sobrante y resumen inexistente', async () => {
    const { p, tarjetaId, resumenId } = await preparar(1000);
    const base = { cuenta_origen_id: p.cuentaId, moneda: 'ARS', importe: 100 };
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, fecha: '2999-01-01' })
      .expect(400);
    await p
      .post(ruta(tarjetaId, resumenId), {
        ...base,
        fecha: '2026-12-28',
        tipo_cambio: 1200,
      })
      .expect(400);
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, fecha: '2026-12-19' })
      .expect(400);
    await p
      .post(ruta(tarjetaId, resumenId), { ...base, fecha: '2026-12-20' })
      .expect(201);
    await p
      .post(ruta(tarjetaId, '00000000-0000-4000-8000-000000000000'), {
        ...base,
        fecha: '2026-12-28',
      })
      .expect(404);
  });

  it('AC-15.14: 100 USD desde cuenta ARS con TC 1200 cancela 120.000 ARS y deja el resumen pagado', async () => {
    const { p, tarjetaId, resumenId } = await preparar(120000);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra del resumen',
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 120000,
        cantidad_cuotas: 1,
      })
      .expect(201);
    await p
      .post(ruta(tarjetaId, resumenId), {
        cuenta_origen_id: p.cuentaId,
        importe: 100,
        moneda: 'USD',
        tipo_cambio: 1200,
        fecha: '2026-12-28',
      })
      .expect(201);
    const r: { estado: string; pagos_ars: string }[] = await db.query(
      'SELECT estado, pagos_ars FROM resumenes_tarjeta WHERE id = $1',
      [resumenId],
    );
    expect(r[0].estado).toBe('pagado');
    expect(Number(r[0].pagos_ars)).toBe(120000);
    const d: { deuda: string }[] = await db.query(
      `SELECT deuda FROM vw_deuda_tarjeta WHERE tarjeta_id = $1 AND moneda = 'ARS'`,
      [tarjetaId],
    );
    expect(Number(d[0].deuda)).toBe(0);
  });

  it('con saldo de cierre en USD, el pago en USD cancela deuda USD y deja el resumen pagado', async () => {
    const { p, tarjetaId, resumenId } = await preparar(0);
    await db.query(
      'UPDATE resumenes_tarjeta SET saldo_cierre_usd = 100 WHERE id = $1',
      [resumenId],
    );
    await p
      .post(ruta(tarjetaId, resumenId), {
        cuenta_origen_id: p.cuentaId,
        importe: 100,
        moneda: 'USD',
        tipo_cambio: 1200,
        fecha: '2026-12-28',
      })
      .expect(201);
    const r: { estado: string; pagos_ars: string }[] = await db.query(
      'SELECT estado, pagos_ars FROM resumenes_tarjeta WHERE id = $1',
      [resumenId],
    );
    expect(r[0].estado).toBe('pagado');
    expect(Number(r[0].pagos_ars)).toBe(120000);
  });
});
