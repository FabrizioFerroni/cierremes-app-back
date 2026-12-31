import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';
import { TarjetaErrorMensaje } from '../../src/api/tarjetas/messages/tarjetas.messages';

// FR-15.3 (issue #73, sub-issue de #41): generar el resumen de un período.
// TDD: estos tests se escriben antes de la implementación (Larry implementa).
//
// Contrato propuesto (a confirmar con Jensen):
//  - POST /tarjetas/:tarjetaId/resumenes, body { periodo: 'AAAA-MM' }.
//  - 201: data.id = id del resumen creado.
//  - 409: el mensaje incluye el id del resumen existente; no se duplica.
//  - 404: tarjeta inexistente o de otro usuario.
//  - 400: período inválido o cuenta que no es tarjeta de crédito.
//  - Cierre y vencimiento salen de tarjetas_calendario del período.
//  - saldo_anterior = saldo_cierre_ars del resumen del mes anterior menos sus pagos_ars.
//  - consumos_ars = compras ARS del período (fecha entre el cierre anterior y el cierre del período).
//  - saldo_cierre_ars = saldo_anterior + consumos_ars (total del resumen).
const TIPO_TARJETA = 'Tarjeta de crédito';

describe('Tarjetas FR-15.3: generar resumen por período', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(cuentaId: string, nombre: string) {
    await db.query(
      `UPDATE cuentas SET tipo = $1, nombre = $2, limite_credito = NULL WHERE id = $3`,
      [TIPO_TARJETA, nombre, cuentaId],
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

  async function sembrarResumenAnterior(usuarioId: string, tarjetaId: string) {
    await db.query(
      `INSERT INTO resumenes_tarjeta (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento, estado, consumos_ars, saldo_cierre_ars)
       VALUES ($1, $2, '2026-12-01', '2026-12-20', '2027-01-10', 'cerrado', 300, 300)`,
      [usuarioId, tarjetaId],
    );
  }

  async function leerResumen(resumenId: string) {
    const [fila] = await db.query(
      `SELECT periodo, fecha_cierre, fecha_vencimiento, saldo_anterior, consumos_ars, saldo_cierre_ars
         FROM resumenes_tarjeta
        WHERE id = $1`,
      [resumenId],
    );
    return fila;
  }

  it('genera el resumen 2027-01 con cierre, vencimiento, saldo anterior y total', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 generar');
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2027-01',
      '2027-01-20',
      '2027-02-10',
    );
    await sembrarResumenAnterior(p.id, tarjetaId);
    await p.post(`/tarjetas/${tarjetaId}/compras`, {
      comercio: 'Consumo del 5 de enero',
      fecha: '2027-01-05',
      categoria_id: p.egresoId,
      moneda: 'ARS',
      total: 1000,
      cantidad_cuotas: 1,
    });

    const res = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-01',
    });

    expect(res.status).toBe(201);
    expect(res.body.data.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    const fila = await leerResumen(res.body.data.id);
    expect(fila.fecha_cierre).toEqual(new Date('2027-01-20T00:00:00.000Z'));
    expect(fila.fecha_vencimiento).toEqual(
      new Date('2027-02-10T00:00:00.000Z'),
    );
    expect(Number(fila.saldo_anterior)).toBe(300);
    expect(Number(fila.consumos_ars)).toBe(1000);
    expect(Number(fila.saldo_cierre_ars)).toBe(1300);
  });

  it('si el período ya existe responde 409 con el id existente y no duplica', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 duplicado');
    await cargarCalendario(
      p.id,
      tarjetaId,
      '2027-01',
      '2027-01-20',
      '2027-02-10',
    );
    const primera = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-01',
    });
    expect(primera.status).toBe(201);
    const existenteId = primera.body.data.id;

    const segunda = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-01',
    });

    expect(segunda.status).toBe(409);
    expect(JSON.stringify(segunda.body)).toContain(existenteId);
    const [{ cantidad }] = await db.query(
      `SELECT COUNT(*)::int AS cantidad FROM resumenes_tarjeta
        WHERE tarjeta_id = $1 AND periodo = '2027-01-01'`,
      [tarjetaId],
    );
    expect(cantidad).toBe(1);
  });

  it('tarjeta inexistente responde 404', async () => {
    const p = await crearPersona(app, db, 0);

    const res = await p.post(
      '/tarjetas/00000000-0000-4000-8000-000000000000/resumenes',
      { periodo: '2027-01' },
    );

    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).toContain(
      TarjetaErrorMensaje.CARD_NOT_FOUND,
    );
  });

  it('tarjeta de otro usuario responde 404 y no crea nada', async () => {
    const dueno = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(dueno.cuentaId, 'FR15 ajena');
    await cargarCalendario(
      dueno.id,
      tarjetaId,
      '2027-01',
      '2027-01-20',
      '2027-02-10',
    );
    const propio = await dueno.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-01',
    });
    expect(propio.status).toBe(201);
    const otro = await crearPersona(app, db, 0);

    const res = await otro.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-02',
    });

    expect(res.status).toBe(404);
    const [{ cantidad }] = await db.query(
      `SELECT COUNT(*)::int AS cantidad FROM resumenes_tarjeta WHERE tarjeta_id = $1`,
      [tarjetaId],
    );
    expect(cantidad).toBe(1);
  });

  it('período con formato inválido responde 400', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 formato');

    const res = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
      periodo: '2027-13',
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      TarjetaErrorMensaje.PERIOD_INVALID,
    );
  });

  it('cuenta que no es tarjeta de crédito responde 400', async () => {
    const p = await crearPersona(app, db, 0);

    const res = await p.post(`/tarjetas/${p.cuentaId}/resumenes`, {
      periodo: '2027-01',
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(
      TarjetaErrorMensaje.NOT_CREDIT_CARD,
    );
  });

  describe('lectura de resúmenes (FR-15.3)', () => {
    async function conDosResumenes() {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 lectura');
      await cargarCalendario(
        p.id,
        tarjetaId,
        '2027-01',
        '2027-01-20',
        '2027-02-10',
      );
      await cargarCalendario(
        p.id,
        tarjetaId,
        '2027-02',
        '2027-02-20',
        '2027-03-10',
      );
      await sembrarResumenAnterior(p.id, tarjetaId);
      await p.post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Consumo lectura',
        fecha: '2027-01-05',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 1000,
        cantidad_cuotas: 1,
      });
      const enero = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
        periodo: '2027-01',
      });
      const febrero = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
        periodo: '2027-02',
      });
      return {
        p,
        tarjetaId,
        enero: enero.body.data.id,
        febrero: febrero.body.data.id,
      };
    }

    it('GET detalle devuelve el resumen con sus importes', async () => {
      const { p, tarjetaId, enero } = await conDosResumenes();

      const res = await p.get(`/tarjetas/${tarjetaId}/resumenes/${enero}`);

      expect(res.status).toBe(200);
      expect(res.body.data.resumen).toMatchObject({
        id: enero,
        periodo: '2027-01',
        fecha_cierre: '2027-01-20',
        fecha_vencimiento: '2027-02-10',
        saldo_anterior: 300,
        consumos_ars: 1000,
        cuotas_ars: 0,
        suscripciones_ars: 0,
        pagos_ars: 0,
        saldo_cierre_ars: 1300,
        saldo_cierre_usd: 0,
        estado: 'cerrado',
      });
    });

    it('GET detalle responde 404 con resumen inexistente o de otra tarjeta', async () => {
      const { p, tarjetaId, enero } = await conDosResumenes();
      const otraTarjeta = await crearTarjeta(
        (await crearPersona(app, db, 0)).cuentaId,
        'x',
      );
      const inexistente = await p.get(
        `/tarjetas/${tarjetaId}/resumenes/00000000-0000-4000-8000-000000000000`,
      );
      const cruzada = await p.get(
        `/tarjetas/${otraTarjeta}/resumenes/${enero}`,
      );

      expect(inexistente.status).toBe(404);
      expect(cruzada.status).toBe(404);
    });

    it('GET detalle de otro usuario responde 404', async () => {
      const { tarjetaId, enero } = await conDosResumenes();
      const otro = await crearPersona(app, db, 0);

      const res = await otro.get(`/tarjetas/${tarjetaId}/resumenes/${enero}`);

      expect(res.status).toBe(404);
    });

    it('GET detalle y lista exponen saldo_cierre_usd de una compra en USD', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.cuentaId, 'FR15 usd');
      await cargarCalendario(
        p.id,
        tarjetaId,
        '2027-01',
        '2027-01-20',
        '2027-02-10',
      );
      await p.post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'Compra en dólares',
        fecha: '2027-01-05',
        categoria_id: p.egresoId,
        moneda: 'USD',
        total: 50,
        cantidad_cuotas: 1,
      });
      const creado = await p.post(`/tarjetas/${tarjetaId}/resumenes`, {
        periodo: '2027-01',
      });
      const id = creado.body.data.id;

      const detalle = await p.get(`/tarjetas/${tarjetaId}/resumenes/${id}`);
      const lista = await p.get(`/tarjetas/${tarjetaId}/resumenes`);

      expect(detalle.body.data.resumen.saldo_cierre_usd).toBe(50);
      expect(detalle.body.data.resumen.saldo_cierre_ars).toBe(0);
      expect(lista.body.data.resumenes[0].saldo_cierre_usd).toBe(50);
    });

    it('GET lista los resúmenes más recientes primero', async () => {
      const { p, tarjetaId, enero, febrero } = await conDosResumenes();

      const res = await p.get(`/tarjetas/${tarjetaId}/resumenes`);

      expect(res.status).toBe(200);
      const ids = res.body.data.resumenes.map((r: { id: string }) => r.id);
      expect(ids.slice(0, 2)).toEqual([febrero, enero]);
      expect(res.body.data.resumenes[0].periodo).toBe('2027-02');
    });

    it('GET lista responde 404 con tarjeta de otro usuario', async () => {
      const { tarjetaId } = await conDosResumenes();
      const otro = await crearPersona(app, db, 0);

      const res = await otro.get(`/tarjetas/${tarjetaId}/resumenes`);

      expect(res.status).toBe(404);
    });
  });
});
