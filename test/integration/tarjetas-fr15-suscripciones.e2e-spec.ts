import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// FR-15.2 (issue #72, sub-issue de #41): suscripciones mensuales con tarjeta de
// crédito. TDD: estos tests deben fallar hasta que exista la API de suscripciones
// (el modelo ya está en la migración 021: suscripciones_tarjeta y
// cargos_suscripcion_tarjeta).
//
// Contrato supuesto (pendiente de confirmar con Jensen y Andy):
//  - POST /tarjetas/:tarjetaId/suscripciones { concepto, categoria_id, moneda,
//    importe, fecha_inicio } -> 201 con mensaje de texto en data.
//  - GET /tarjetas/:tarjetaId/suscripciones -> data.suscripciones[] { id, ... }.
//  - GET /tarjetas/:tarjetaId/suscripciones/:suscripcionId/cargos ->
//    data.cargos[] { periodo, fecha_cargo, fecha_vencimiento, importe, moneda,
//    movimiento_id, estado }.
//  - GET /movimientos/:id -> data { id, fecha, importe, ... } (ya existe).
//  - Calendario de la tarjeta cargado con cargarCalendario (tabla
//    tarjetas_calendario, ya existe).
const TIPO_TARJETA = 'Tarjeta de crédito';
const CONCEPTO = 'Suscripción FR15';

describe('Tarjetas FR-15.2: suscripciones mensuales con tarjeta', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(p: { cuentaId: string }, nombre: string) {
    await db.query('UPDATE cuentas SET tipo = $1, nombre = $2 WHERE id = $3', [
      TIPO_TARJETA,
      nombre,
      p.cuentaId,
    ]);
    return p.cuentaId;
  }

  async function cargarCalendario(
    p: { id: string },
    tarjetaId: string,
    periodo: string,
    cierre: string,
    vencimiento: string,
  ) {
    await db.query(
      `INSERT INTO tarjetas_calendario (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento)
       VALUES ($1, $2, $3, $4, $5)`,
      [p.id, tarjetaId, `${periodo}-01`, cierre, vencimiento],
    );
  }

  async function suscripcionDe(
    p: { get: (url: string) => any; post: (url: string, body: object) => any },
    tarjetaId: string,
  ) {
    const lista = await p.get(`/tarjetas/${tarjetaId}/suscripciones`);
    expect(lista.status).toBe(200);
    return lista.body.data.suscripciones[0];
  }

  it('AC-15.16: suscripción mensual en USD comprada antes del cierre cae en el resumen de ese cierre y vence con él', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p, 'FR15 susc USD');
    await cargarCalendario(p, tarjetaId, '2026-12', '2026-12-27', '2027-01-27');
    await p
      .post(`/tarjetas/${tarjetaId}/suscripciones`, {
        concepto: CONCEPTO,
        categoria_id: p.egresoId,
        moneda: 'USD',
        importe: 10,
        fecha_inicio: '2026-12-10',
      })
      .expect(201);
    const suscripcion = await suscripcionDe(p, tarjetaId);
    const res = await p.get(
      `/tarjetas/${tarjetaId}/suscripciones/${suscripcion.id}/cargos`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.cargos).toHaveLength(1);
    const cargo = res.body.data.cargos[0];
    expect(cargo.periodo.slice(0, 10)).toBe('2026-12-01');
    expect(cargo.fecha_vencimiento.slice(0, 10)).toBe('2027-01-27');
    expect(cargo.moneda).toBe('USD');
    expect(Number(cargo.importe)).toBe(10);
    const movimiento = await p
      .get(`/movimientos/${cargo.movimiento.id}`)
      .expect(200);
    expect(String(movimiento.body.data.fecha).slice(0, 10)).toBe('2027-01-27');
  });

  it('AC-15.17: suscripción mensual en ARS cargada después del cierre entra en el resumen del mes siguiente', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p, 'FR15 susc ARS');
    await cargarCalendario(p, tarjetaId, '2026-12', '2026-12-27', '2027-01-27');
    await cargarCalendario(p, tarjetaId, '2027-01', '2027-01-27', '2027-02-27');
    await p
      .post(`/tarjetas/${tarjetaId}/suscripciones`, {
        concepto: CONCEPTO,
        categoria_id: p.egresoId,
        moneda: 'ARS',
        importe: 5000,
        fecha_inicio: '2026-12-28',
      })
      .expect(201);
    const suscripcion = await suscripcionDe(p, tarjetaId);
    const res = await p.get(
      `/tarjetas/${tarjetaId}/suscripciones/${suscripcion.id}/cargos`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.cargos).toHaveLength(1);
    const cargo = res.body.data.cargos[0];
    expect(cargo.periodo.slice(0, 10)).toBe('2027-01-01');
    expect(cargo.fecha_vencimiento.slice(0, 10)).toBe('2027-02-27');
    expect(cargo.moneda).toBe('ARS');
    expect(Number(cargo.importe)).toBe(5000);
    const movimiento = await p
      .get(`/movimientos/${cargo.movimiento.id}`)
      .expect(200);
    expect(String(movimiento.body.data.fecha).slice(0, 10)).toBe('2027-02-27');
  });

  it('cargo de suscripción: trae movimiento {id, importe, fecha, estado} y no trae movimiento_id', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p, 'FR15 susc forma');
    await cargarCalendario(p, tarjetaId, '2026-12', '2026-12-27', '2027-01-27');
    await p
      .post(`/tarjetas/${tarjetaId}/suscripciones`, {
        concepto: CONCEPTO,
        categoria_id: p.egresoId,
        moneda: 'ARS',
        importe: 5000,
        fecha_inicio: '2026-12-10',
      })
      .expect(201);
    const suscripcion = await suscripcionDe(p, tarjetaId);
    const res = await p.get(
      `/tarjetas/${tarjetaId}/suscripciones/${suscripcion.id}/cargos`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.cargos).toHaveLength(1);
    const cargo = res.body.data.cargos[0];
    expect(cargo).not.toHaveProperty('movimiento_id');
    expect(cargo.movimiento).toBeDefined();
    expect(Object.keys(cargo.movimiento).sort()).toEqual([
      'estado',
      'fecha',
      'id',
      'importe',
    ]);
  });
});
