import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// FR-15 (issue #41), primera parte: calendario de tarjeta, compras en cuotas,
// anulación y previsualización de cuotas por terminar. TDD: estos tests deben
// fallar hasta que exista la API de tarjetas (la migración 021 ya está aplicada
// en la base temporal, no en cierremes_test).
//
// Contrato supuesto (pendiente de confirmar con Jensen y Andy):
//  - POST /tarjetas/:tarjetaId/compras { comercio, fecha, categoria_id, moneda,
//    total, cantidad_cuotas } -> 201 con mensaje de texto en data.
//  - GET /tarjetas/:tarjetaId/compras -> data.compras[] con cuotas[]
//    { numero, importe, fecha_vencimiento, movimiento: { id, ... } }.
//  - POST /tarjetas/:tarjetaId/compras/:compraId/anular -> 200 texto.
//  - GET /tarjetas/:tarjetaId/calendario -> data.calendario[] { periodo,
//    fecha_cierre, fecha_vencimiento }.
//  - PUT /tarjetas/:tarjetaId/calendario/:periodo { fecha_cierre,
//    fecha_vencimiento } -> 200 texto.
//  - GET /tarjetas/cuotas-por-terminar -> data.compras[] { compra_id,
//    cuotas_restantes, fecha_ultima_cuota }.
const TIPO_TARJETA = 'Tarjeta de crédito';
const COMERCIO = 'Comercio-FR15';

describe('Tarjetas FR-15: calendario, cuotas, anulación y previsualización', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(p: { id: string; cuentaId: string }) {
    await db.query('UPDATE cuentas SET tipo = $1 WHERE id = $2', [
      TIPO_TARJETA,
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

  it('AC-15.1: 120.000 en 12 cuotas genera 12 cuotas de 10.000 que suman 120.000', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 120000,
        cantidad_cuotas: 12,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    expect(res.status).toBe(200);
    const cuotas = res.body.data.compras[0].cuotas;
    expect(cuotas).toHaveLength(12);
    expect(
      cuotas.every((c: { importe: number }) => Number(c.importe) === 10000),
    ).toBe(true);
    const suma = cuotas.reduce(
      (t: number, c: { importe: number }) => t + Number(c.importe),
      0,
    );
    expect(suma).toBe(120000);
  });

  it('AC-15.2: 100 en 3 cuotas genera 33,33 + 33,33 + 33,34', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 100,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const importes = res.body.data.compras[0].cuotas.map(
      (c: { importe: number }) => Number(c.importe),
    );
    expect(importes).toEqual([33.33, 33.33, 33.34]);
  });

  it('AC-15.3: la cuota cuenta como egreso del mes de vencimiento, no del mes de compra', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await cargarCalendario(p, tarjetaId, '2026-12', '2026-12-27', '2027-01-27');
    await cargarCalendario(p, tarjetaId, '2027-01', '2027-01-27', '2027-02-27');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 10000,
        cantidad_cuotas: 2,
      })
      .expect(201);
    const compra = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const mov = compra.body.data.compras[0].cuotas[0].movimiento.id;
    const movimiento = await p.get(`/movimientos/${mov}`).expect(200);
    expect(String(movimiento.body.data.fecha).slice(0, 7)).toBe('2027-01');
    const diciembre = await p
      .get('/movimientos/mensual?mes=2026-12')
      .expect(200);
    expect(Number(diciembre.body.data.resumen.pendientes)).toBe(0);
    const enero = await p.get('/movimientos/mensual?mes=2027-01').expect(200);
    expect(Number(enero.body.data.resumen.pendientes)).toBe(-5000);
  });

  // FR-15.5: anulación lógica. Nada se borra: la compra y sus cuotas quedan
  // como 'anulada'. Ver tarjetas-fr15-anulacion-nota.e2e-spec.ts.
  it('AC-15.8: anular una compra con 3 cuotas pendientes las deja anuladas sin borrarlas', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 900,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const compra = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const { id: compraId, cuotas } = compra.body.data.compras[0];
    await p
      .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
      .expect(200);
    const filas: { estado: string }[] = await db.query(
      'SELECT estado FROM cuotas_tarjeta WHERE compra_id = $1',
      [compraId],
    );
    expect(filas).toHaveLength(cuotas.length);
    for (const f of filas) {
      expect(f.estado).toBe('anulada');
    }
  });

  it('AC-15.8: anular una compra con una cuota pagada se rechaza y pide nota de crédito', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 200,
        cantidad_cuotas: 2,
      })
      .expect(201);
    const compra = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const compraId = compra.body.data.compras[0].id;
    await db.query(
      `UPDATE cuotas_tarjeta SET estado = 'pagada', pagada_en = now()
       WHERE compra_id = $1 AND numero = 1`,
      [compraId],
    );
    const res = await p.post(
      `/tarjetas/${tarjetaId}/compras/${compraId}/anular`,
    );
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toMatch(/nota de crédito/i);
  });

  it('AC-15.10: compra de 10.000 en 2 cuotas el 20/12 con cierre 27 y vencimiento 27 vence el 27/01 y el 27/02', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await cargarCalendario(p, tarjetaId, '2026-12', '2026-12-27', '2027-01-27');
    await cargarCalendario(p, tarjetaId, '2027-01', '2027-01-27', '2027-02-27');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 10000,
        cantidad_cuotas: 2,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const [c1, c2] = res.body.data.compras[0].cuotas;
    expect(Number(c1.importe)).toBe(5000);
    expect(String(c1.fecha_vencimiento).slice(0, 10)).toBe('2027-01-27');
    expect(Number(c2.importe)).toBe(5000);
    expect(String(c2.fecha_vencimiento).slice(0, 10)).toBe('2027-02-27');
  });

  it('AC-15.11: una compra en USD con 2 cuotas se rechaza con mensaje claro', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    const res = await p.post(`/tarjetas/${tarjetaId}/compras`, {
      comercio: COMERCIO,
      fecha: '2026-12-20',
      categoria_id: p.egresoId,
      moneda: 'USD',
      total: 300,
      cantidad_cuotas: 2,
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/USD/);
    expect(JSON.stringify(res.body)).toMatch(/pago único|1 cuota/i);
    const lista = await p.get(`/tarjetas/${tarjetaId}/compras`);
    expect(lista.body.data.compras).toHaveLength(0);
  });

  it('AC-15.12: configurar febrero y marzo no altera los meses anteriores', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    await cargarCalendario(p, tarjetaId, '2027-01', '2027-01-27', '2027-02-27');
    await p
      .put(`/tarjetas/${tarjetaId}/calendario/2027-02`, {
        fecha_cierre: '2027-02-26',
        fecha_vencimiento: '2027-03-06',
      })
      .expect(200);
    await p
      .put(`/tarjetas/${tarjetaId}/calendario/2027-03`, {
        fecha_cierre: '2027-03-28',
        fecha_vencimiento: '2027-04-08',
      })
      .expect(200);
    const res = await p.get(`/tarjetas/${tarjetaId}/calendario`);
    const filas = res.body.data.calendario.map(
      (f: {
        periodo: string;
        fecha_cierre: string;
        fecha_vencimiento: string;
      }) => ({
        periodo: String(f.periodo).slice(0, 7),
        cierre: String(f.fecha_cierre).slice(0, 10),
        vencimiento: String(f.fecha_vencimiento).slice(0, 10),
      }),
    );
    expect(filas).toEqual([
      { periodo: '2027-01', cierre: '2027-01-27', vencimiento: '2027-02-27' },
      { periodo: '2027-02', cierre: '2027-02-26', vencimiento: '2027-03-06' },
      { periodo: '2027-03', cierre: '2027-03-28', vencimiento: '2027-04-08' },
    ]);
  });

  it('AC-15.15: el plan con cuotas por terminar muestra cuotas restantes y fecha de la última', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await crearTarjeta(p);
    for (let mes = 0; mes < 13; mes++) {
      const d = new Date(Date.UTC(2026, 11 + mes, 1));
      const periodo = d.toISOString().slice(0, 7);
      const siguiente = new Date(Date.UTC(2026, 12 + mes, 1))
        .toISOString()
        .slice(0, 7);
      await cargarCalendario(
        p,
        tarjetaId,
        periodo,
        `${periodo}-27`,
        `${siguiente}-27`,
      );
    }
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: COMERCIO,
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 120000,
        cantidad_cuotas: 12,
      })
      .expect(201);
    const compra = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const compraId = compra.body.data.compras[0].id;
    const res = await p.get('/tarjetas/cuotas-por-terminar');
    expect(res.status).toBe(200);
    const fila = res.body.data.compras.find(
      (c: { compra_id: string }) => c.compra_id === compraId,
    );
    expect(fila.cuotas_restantes).toBe(12);
    expect(String(fila.fecha_ultima_cuota).slice(0, 10)).toBe('2027-12-27');
  });
});

// Forma de respuesta anidada (pedido de Fabrizio, TDD): objeto tarjeta en cuotas por terminar,
// y objetos categoria y movimiento dentro de cada cuota de las compras.
describe('Tarjetas FR-15: forma de respuesta con objetos anidados', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function tarjetaDePrueba(p: { cuentaId: string }, nombre: string) {
    await db.query('UPDATE cuentas SET tipo = $1, nombre = $2 WHERE id = $3', [
      TIPO_TARJETA,
      nombre,
      p.cuentaId,
    ]);
    return p.cuentaId;
  }

  it('cuotas por terminar: cada item trae el objeto tarjeta con id, nombre, moneda y tipo', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await tarjetaDePrueba(p, 'FR15 forma tarjeta');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'FR15-FORMA-TARJETA',
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 300,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const compra = await p.get(`/tarjetas/${tarjetaId}/compras`);
    const compraId = compra.body.data.compras[0].id;
    const res = await p.get('/tarjetas/cuotas-por-terminar');
    expect(res.status).toBe(200);
    const fila = res.body.data.compras.find(
      (c: { compra_id: string }) => c.compra_id === compraId,
    );
    expect(fila).toBeDefined();
    expect(fila.tarjeta).toBeDefined();
    expect(Object.keys(fila.tarjeta).sort()).toEqual([
      'id',
      'moneda',
      'nombre',
      'tipo',
    ]);
    expect(fila.tarjeta).toMatchObject({
      id: tarjetaId,
      nombre: 'FR15 forma tarjeta',
      tipo: TIPO_TARJETA,
    });
  });

  it('compras: cada cuota trae categoria (id, nombre) y movimiento (id, importe, fecha, estado)', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await tarjetaDePrueba(p, 'FR15 forma cuotas');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'FR15-FORMA-CUOTAS',
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 300,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    expect(res.status).toBe(200);
    const categorias: { nombre: string }[] = await db.query(
      'SELECT nombre FROM categorias WHERE id = $1',
      [p.egresoId],
    );
    const cuotas = res.body.data.compras[0].cuotas;
    expect(cuotas).toHaveLength(3);
    for (const cuota of cuotas) {
      expect(cuota.categoria).toBeDefined();
      expect(Object.keys(cuota.categoria).sort()).toEqual(['id', 'nombre']);
      expect(cuota.categoria).toMatchObject({
        id: p.egresoId,
        nombre: categorias[0].nombre,
      });
      expect(cuota.movimiento).toBeDefined();
      expect(Object.keys(cuota.movimiento).sort()).toEqual([
        'estado',
        'fecha',
        'id',
        'importe',
      ]);
      expect(Number(cuota.movimiento.importe)).toBe(Number(cuota.importe));
    }
  });

  it('compras: la cuota no trae la clave movimiento_id (el id sale de movimiento.id)', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await tarjetaDePrueba(p, 'FR15 sin movimiento_id');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'FR15-SIN-MOV-ID',
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 300,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    expect(res.status).toBe(200);
    const cuotas = res.body.data.compras[0].cuotas;
    expect(cuotas).toHaveLength(3);
    for (const cuota of cuotas) {
      expect(cuota).not.toHaveProperty('movimiento_id');
      expect(cuota.movimiento.id).toEqual(expect.any(String));
    }
  });

  it('compras: cada compra trae categoria {id, nombre} y no trae categoria_id', async () => {
    const p = await crearPersona(app, db, 500);
    const tarjetaId = await tarjetaDePrueba(p, 'FR15 forma compra');
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: 'FR15-FORMA-COMPRA',
        fecha: '2026-12-20',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: 300,
        cantidad_cuotas: 3,
      })
      .expect(201);
    const categorias: { nombre: string }[] = await db.query(
      'SELECT nombre FROM categorias WHERE id = $1',
      [p.egresoId],
    );
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`);
    expect(res.status).toBe(200);
    const compras = res.body.data.compras;
    expect(compras.length).toBeGreaterThan(0);
    for (const compra of compras) {
      expect(compra).not.toHaveProperty('categoria_id');
      expect(compra.categoria).toBeDefined();
      expect(Object.keys(compra.categoria).sort()).toEqual(['id', 'nombre']);
      expect(compra.categoria).toMatchObject({
        id: p.egresoId,
        nombre: categorias[0].nombre,
      });
    }
  });
});
