import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from './support/app';

// FR-15.5 (issue #75), nivel HTTP de punta a punta. TDD: deben fallar hasta
// implementar la anulación con nota de crédito (AC-15.8).
//
// Contrato:
//  - POST /tarjetas/:tarjetaId/compras/:compraId/anular
//    · sin cuotas pagadas -> 200
//    · con cuota pagada   -> 409 en la misma respuesta (la nota ya quedó creada)
//    · ya anulada         -> 409
//    · compra o tarjeta inexistente o ajena -> 404; cuenta que no es tarjeta -> 400
//  - GET /tarjetas/:tarjetaId/compras -> data.compras[] con estado
const TIPO_TARJETA = 'Tarjeta de crédito';

describe('Tarjetas FR-15.5: anulación con nota de crédito (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  // La tarjeta es una cuenta nueva; p.cuentaId queda como cuenta bancaria.
  async function crearTarjeta(p: { id: string }, nombre: string) {
    const cuenta = await crearCuenta(db, p.id, 0);
    await db.query(
      'UPDATE cuentas SET tipo = $1, nombre = $2, limite_credito = $3 WHERE id = $4',
      [TIPO_TARJETA, nombre, 50000, cuenta.id],
    );
    return cuenta.id as string;
  }

  async function comprarUnica(
    p: {
      post: (url: string, body?: object) => any;
      egresoId: string;
      get: (url: string) => any;
    },
    tarjetaId: string,
    comercio: string,
    cuotas: number,
    total: number,
  ) {
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio,
        fecha: '2026-12-10',
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total,
        cantidad_cuotas: cuotas,
      })
      .expect(201);
    const res = await p.get(`/tarjetas/${tarjetaId}/compras`).expect(200);
    const compra = res.body.data.compras.find(
      (c: { comercio: string }) => c.comercio === comercio,
    );
    return compra.id as string;
  }

  it('AC-15.8.1: anular sin cuotas pagadas responde 200 y la compra queda anulada en el listado', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p, 'FR15.5 e2e 200');
    const compraId = await comprarUnica(p, tarjetaId, 'FR15.5 e2e 200', 3, 900);

    await p
      .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
      .expect(200);

    const res = await p.get(`/tarjetas/${tarjetaId}/compras`).expect(200);
    const compra = res.body.data.compras.find(
      (c: { id: string }) => c.id === compraId,
    );
    expect(compra.estado).toBe('anulada');
  });

  it('AC-15.8.2: anular con cuota pagada responde 409 en la misma llamada y deja la nota', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p, 'FR15.5 e2e 409');
    const compraId = await comprarUnica(p, tarjetaId, 'FR15.5 e2e 409', 3, 900);
    await db.query(
      `UPDATE cuotas_tarjeta SET estado = 'pagada', pagada_en = now()
        WHERE compra_id = $1 AND numero = 1`,
      [compraId],
    );

    const res = await p.post(
      `/tarjetas/${tarjetaId}/compras/${compraId}/anular`,
    );
    expect(res.status).toBe(409);

    const notas: { monto: string; moneda: string }[] = await db.query(
      'SELECT monto, moneda FROM notas_credito_tarjeta WHERE compra_id = $1',
      [compraId],
    );
    expect(notas).toHaveLength(1);
    expect(notas[0].monto).toBe('300.00');
    expect(notas[0].moneda).toBe('ARS');

    const listado = await p.get(`/tarjetas/${tarjetaId}/compras`).expect(200);
    const compra = listado.body.data.compras.find(
      (c: { id: string }) => c.id === compraId,
    );
    expect(compra.estado).toBe('anulada');
  });

  it('AC-15.8.3: segunda anulación responde 409 y no crea otra nota', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p, 'FR15.5 e2e doble');
    const compraId = await comprarUnica(
      p,
      tarjetaId,
      'FR15.5 e2e doble',
      3,
      900,
    );
    await db.query(
      `UPDATE cuotas_tarjeta SET estado = 'pagada', pagada_en = now()
        WHERE compra_id = $1 AND numero = 1`,
      [compraId],
    );
    await p
      .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
      .expect(409);

    await p
      .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
      .expect(409);

    const notas: { id: string }[] = await db.query(
      'SELECT id FROM notas_credito_tarjeta WHERE compra_id = $1',
      [compraId],
    );
    expect(notas).toHaveLength(1);
  });

  it('AC-15.8.7: compra inexistente responde 404 y cuenta bancaria como tarjeta responde 400', async () => {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(p, 'FR15.5 e2e validaciones');
    const compraId = await comprarUnica(
      p,
      tarjetaId,
      'FR15.5 e2e validaciones',
      1,
      200,
    );

    await p
      .post(
        `/tarjetas/${tarjetaId}/compras/00000000-0000-4000-8000-000000000000/anular`,
      )
      .expect(404);
    await p
      .post(`/tarjetas/${p.cuentaId}/compras/${compraId}/anular`)
      .expect(400);

    const res = await p.get(`/tarjetas/${tarjetaId}/compras`).expect(200);
    const compra = res.body.data.compras.find(
      (c: { id: string }) => c.id === compraId,
    );
    expect(compra.estado).toBe('activa');
  });
});
