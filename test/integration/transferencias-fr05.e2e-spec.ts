import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

// FR-05 (issue #38), nivel integración: API + base temporal.
// Pruebas escritas antes del código. Supuestos de contrato a confirmar:
//  - POST /transferencias { cuenta_origen_id, cuenta_destino_id, importe,
//    fecha, estado, nota? } responde 201 con el mensaje en data.
//  - DELETE /transferencias/:id borra las dos patas de la interna.
//  - movimientos.alias_cbu (text, nullable) y POST /movimientos lo acepta.
// La interna se prueba en la misma moneda (v1). FR-10 queda fuera.

const RUTA = '/transferencias';
const MES = '2026-03';
const FECHA = '2026-03-10';
const CONTRAPARTE = 'María Gómez';

const transferir = (
  p: { post: (url: string, body?: object) => any },
  origen: string,
  destino: string,
  importe: number,
  extra: object = {},
) =>
  p.post(RUTA, {
    cuenta_origen_id: origen,
    cuenta_destino_id: destino,
    importe,
    fecha: FECHA,
    estado: 1,
    ...extra,
  });

const externa = (
  p: {
    cuentaId: string;
    egresoId: string;
    post: (u: string, b?: object) => any;
  },
  concepto: string,
  extra: object = {},
) =>
  p.post('/movimientos', {
    tipo: 'Egreso',
    estado: 1,
    fecha: FECHA,
    concepto,
    movimiento: 200,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    transferencia_tipo: 'externa',
    contraparte: CONTRAPARTE,
    ...extra,
  });

describe('FR-05 Transferencias internas y externas (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const cantidadMovimientos = async (usuarioId: string) =>
    Number(
      (
        await db.query(
          'SELECT count(*)::int AS n FROM movimientos WHERE usuario_id = $1',
          [usuarioId],
        )
      )[0].n,
    );

  // --- AC-05.1 -------------------------------------------------------------
  it('AC-05.1: transferir 300 de A (1000) a B (200) deja A=700 y B=500', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);

    await transferir(p, p.cuentaId, b.id, 300).expect(201);

    expect(await saldoDe(db, p.cuentaId)).toBe(700);
    expect(await saldoDe(db, b.id)).toBe(500);
  });

  // --- AC-05.2 -------------------------------------------------------------
  it('AC-05.2: una interna no cambia ingresos, egresos ni neto del mes', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);
    await p
      .post('/movimientos', {
        tipo: 'Ingreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'sueldo',
        movimiento: 100,
        categoria_id: p.ingresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'super',
        movimiento: 40,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);

    const antes = (await p.get(`/movimientos/mensual?mes=${MES}`).expect(200))
      .body.data.resumen;
    await transferir(p, p.cuentaId, b.id, 300).expect(201);
    const despues = (await p.get(`/movimientos/mensual?mes=${MES}`).expect(200))
      .body.data.resumen;

    expect(antes.neto).toBe(60);
    expect({
      ingresosPagados: despues.ingresosPagados,
      egresosPagados: despues.egresosPagados,
      neto: despues.neto,
    }).toEqual({
      ingresosPagados: antes.ingresosPagados,
      egresosPagados: antes.egresosPagados,
      neto: antes.neto,
    });
  });

  // --- AC-05.3 -------------------------------------------------------------
  it('AC-05.3: borrar la transferencia interna restaura ambos saldos', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);
    await transferir(p, p.cuentaId, b.id, 300).expect(201);
    const [{ id }] = await db.query(
      'SELECT transferencia_id AS id FROM movimientos WHERE usuario_id = $1 AND transferencia_id IS NOT NULL LIMIT 1',
      [p.id],
    );

    await p.delete(`${RUTA}/${id}`).expect(200);

    expect(await saldoDe(db, p.cuentaId)).toBe(1000);
    expect(await saldoDe(db, b.id)).toBe(200);
  });

  // --- AC-05.4 -------------------------------------------------------------
  it('AC-05.4: una interna a la misma cuenta se rechaza y no mueve saldo', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await transferir(p, p.cuentaId, p.cuentaId, 300).expect(
      400,
    );

    expect(JSON.stringify(body)).toMatch(/misma cuenta|distint/i);
    expect(await saldoDe(db, p.cuentaId)).toBe(1000);
    expect(await cantidadMovimientos(p.id)).toBe(0);
  });

  // --- AC-05.5 -------------------------------------------------------------
  it('AC-05.5: externa de 200 a María Gómez descuenta, suma a egresos y sale en el export con la contraparte', async () => {
    const p = await crearPersona(app, db, 1000);

    await externa(p, 'envío externo').expect(201);

    expect(await saldoDe(db, p.cuentaId)).toBe(800);
    const resumen = (await p.get(`/movimientos/mensual?mes=${MES}`).expect(200))
      .body.data.resumen;
    expect(resumen.egresosPagados).toBe(200);

    const csv = await p
      .get(`/movimientos/export?desde=${MES}-01&hasta=${MES}-31`)
      .expect(200);
    expect(csv.text).toContain(CONTRAPARTE);
    expect(csv.text).toMatch(/200\.00/);
  });

  // --- AC-05.6 -------------------------------------------------------------
  it('AC-05.6: externa sin contraparte se rechaza con mensaje claro (no error de base) y no guarda nada', async () => {
    const p = await crearPersona(app, db, 1000);

    const { body } = await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: FECHA,
        concepto: 'sin contraparte',
        movimiento: 200,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        transferencia_tipo: 'externa',
      })
      .expect(400);

    expect(JSON.stringify(body)).toMatch(/contraparte/i);
    expect(JSON.stringify(body)).not.toMatch(/ck_mov|constraint|violat/i);
    expect(await saldoDe(db, p.cuentaId)).toBe(1000);
    expect(await cantidadMovimientos(p.id)).toBe(0);
  });

  // --- AC-05.7 -------------------------------------------------------------
  it('AC-05.7: una externa no crea ingreso ni movimiento en otra cuenta', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);

    await externa(p, 'envío sin destino en sistema').expect(201);

    expect(await cantidadMovimientos(p.id)).toBe(1);
    const enOtra = await db.query(
      'SELECT count(*)::int AS n FROM movimientos WHERE cuenta_id = $1',
      [b.id],
    );
    expect(Number(enOtra[0].n)).toBe(0);
    expect(await saldoDe(db, b.id)).toBe(200);
  });

  // --- AC-05.8 -------------------------------------------------------------
  it('AC-05.8: la interna se crea solo con origen, destino, importe y fecha (sin alias ni CBU)', async () => {
    const p = await crearPersona(app, db, 1000);
    const b = await crearCuenta(db, p.id, 200);

    await transferir(p, p.cuentaId, b.id, 50).expect(201);

    const filas = await db.query(
      `SELECT contraparte, alias_cbu FROM movimientos
        WHERE usuario_id = $1 AND transferencia_tipo = 'interna'`,
      [p.id],
    );
    expect(filas.length).toBe(2);
    filas.forEach(
      (f: { contraparte: string | null; alias_cbu: string | null }) => {
        expect(f.contraparte).toBeNull();
        expect(f.alias_cbu).toBeNull();
      },
    );
  });

  it.todo(
    'AC-05.8: el formulario muestra dos selectores de cuenta (origen y destino); es del frontend, fuera de este repo',
  );

  // --- AC-05.9 -------------------------------------------------------------
  it('AC-05.9: la externa guarda alias/CBU en un campo aparte de la contraparte', async () => {
    const p = await crearPersona(app, db, 1000);

    await externa(p, 'envío con alias', {
      alias_cbu: 'maria.gomez.alias',
    }).expect(201);

    const [fila] = await db.query(
      'SELECT contraparte, alias_cbu FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    expect(fila.contraparte).toBe(CONTRAPARTE);
    expect(fila.alias_cbu).toBe('maria.gomez.alias');
  });

  it('AC-05.9: la externa se puede guardar sin alias/CBU', async () => {
    const p = await crearPersona(app, db, 1000);

    await externa(p, 'envío sin alias').expect(201);

    const [fila] = await db.query(
      'SELECT contraparte, alias_cbu FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    expect(fila.contraparte).toBe(CONTRAPARTE);
    expect(fila.alias_cbu).toBeNull();
  });
});
