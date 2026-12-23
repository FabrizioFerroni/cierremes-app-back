import type { Response as SuperResponse } from 'superagent';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from './support/app';

// FR-03 (issue #34), flujos HTTP completos. Escritos antes del código.
const PAGADO = 1;

/** Un 400 por campo desconocido no prueba la regla (ver integración). */
const sinCampoNoPermitido = (res: { body: unknown }) => {
  expect(JSON.stringify(res.body)).not.toMatch(/should not exist/);
};

/** Lee el cuerpo crudo (bytes), sin decodificar, para ver el BOM. */
const binario = (
  res: SuperResponse,
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const trozos: Buffer[] = [];
  flujo.on('data', (c: Buffer) => trozos.push(c));
  flujo.on('end', () => cb(null, Buffer.concat(trozos)));
};

describe('FR-03 Movimientos (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const ultimoId = async (p: Persona) => {
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila.id as string;
  };

  it('AC-03.7: alta con contraparte y nota; el detalle y el listado las muestran', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: 'honorarios',
        movimiento: 100,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        contraparte: 'Juan Pérez',
        nota: 'Pagado en efectivo',
      })
      .expect(201);

    const id = await ultimoId(p);
    const detalle = await p.get(`/movimientos/${id}`).expect(200);
    expect(detalle.body.data.contraparte).toBe('Juan Pérez');
    expect(detalle.body.data.nota).toBe('Pagado en efectivo');

    const listado = await p.get('/movimientos?limit=50').expect(200);
    expect(JSON.stringify(listado.body)).toContain('Juan Pérez');
  });

  it('AC-03.4: borrar un ingreso lo saca del listado y resta; restaurar lo devuelve y suma', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', {
        tipo: 'Ingreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: 'reintegro',
        movimiento: 200,
        categoria_id: p.ingresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    const id = await ultimoId(p);
    expect(await saldoDe(db, p.cuentaId)).toBe(700);

    await p.delete(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
    const sinBorrado = await p.get('/movimientos?limit=50').expect(200);
    expect(JSON.stringify(sinBorrado.body)).not.toContain(id);

    await p.post(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(700);
    const conRestaurado = await p.get('/movimientos?limit=50').expect(200);
    expect(JSON.stringify(conRestaurado.body)).toContain(id);
  });

  it('AC-03.7 export: GET /movimientos/export devuelve CSV con contraparte y sin ella vacía', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: 'honorarios',
        movimiento: 100,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        contraparte: 'Juan Pérez',
      })
      .expect(201);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: 'compra',
        movimiento: 50,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const [cabecera, ...filas] = res.text.trim().split(/\r?\n/);
    expect(cabecera).toBe(
      'fecha,descripción,monto,cuenta,categoría,estado,contraparte',
    );
    expect(filas).toHaveLength(2);
    expect(filas.some((f) => f.includes('Juan Pérez'))).toBe(true);
    expect(
      filas.filter((f) => !f.includes('Juan Pérez'))[0].endsWith(','),
    ).toBe(true);
  });

  it('AC-03.7 export: descarga adjunta .csv, escapa =fórmulas y entrecomilla campos con coma', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: '=1+1, "raro"',
        movimiento: 10,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;.*\.csv"$/);
    expect(res.headers['content-type']).toMatch(
      /^text\/csv;\s*charset=utf-8$/i,
    );
    expect(res.text).toContain(`"'=1+1, ""raro"""`);
  });

  it('AC-03.6 total neto: GET /movimientos/total?mes da ingresos pagados menos egresos pagados', async () => {
    const p = await crearPersona(app, db, 5000);
    await p
      .post('/movimientos', {
        tipo: 'Ingreso',
        estado: PAGADO,
        fecha: '2026-11-10',
        concepto: 'sueldo',
        movimiento: 200,
        categoria_id: p.ingresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-11-20',
        concepto: 'compra',
        movimiento: 50,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 0,
        fecha: '2026-11-25',
        concepto: 'pendiente',
        movimiento: 300,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(150);
  });

  it('TR e2e: interna no altera el neto, externa cuenta como egreso y externa sin contraparte da 400', async () => {
    const p = await crearPersona(app, db, 5000);
    const cuerpo = {
      tipo: 'Egreso',
      estado: PAGADO,
      fecha: '2026-11-10',
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: p.cuentaId,
    };
    await p.post('/movimientos', { ...cuerpo, concepto: 'comun' }).expect(201);
    const otra = await crearCuenta(db, p.id, 0);
    await p
      .post('/transferencias', {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: otra.id,
        importe: 200,
        fecha: '2026-11-10',
        estado: PAGADO,
      })
      .expect(201);
    await p
      .post('/movimientos', {
        ...cuerpo,
        concepto: 'externa',
        transferencia_tipo: 'externa',
        movimiento: 150,
        contraparte: 'María Gómez',
      })
      .expect(201);
    await p
      .post('/movimientos', {
        ...cuerpo,
        concepto: 'sin contraparte',
        transferencia_tipo: 'externa',
      })
      .expect(400)
      .expect(sinCampoNoPermitido);

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(-250);
  });

  it('BOM: el export e2e empieza con BOM UTF-8 y conserva los acentos', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: PAGADO,
        fecha: '2026-12-01',
        concepto: 'café con medialunas',
        movimiento: 10,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const res = await p
      .get('/movimientos/export')
      .buffer(true)
      .parse(binario)
      .expect(200);
    const cuerpo = res.body as Buffer;
    expect(cuerpo.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(
      true,
    );
    const resto = cuerpo.subarray(3);
    expect(Buffer.from(resto.toString('utf8'), 'utf8').equals(resto)).toBe(
      true,
    );
    expect(resto.toString('utf8')).toContain('café con medialunas');
    expect(res.headers['content-type']).toMatch(
      /^text\/csv;\s*charset=utf-8$/i,
    );
  });
});
