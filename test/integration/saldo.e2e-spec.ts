import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

const PAGADO = 1;
const PENDIENTE = 0;

describe('Saldo (FR-03)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const mov = (p: Persona, extra: object = {}) => ({
    tipo: 'Egreso',
    estado: PAGADO,
    fecha: '2026-12-01',
    concepto: 'compra',
    movimiento: 100,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    ...extra,
  });

  const alta = async (p: Persona, extra: object = {}) => {
    await p.post('/movimientos', mov(p, extra)).expect(201);
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila.id as string;
  };

  it('AC-01.2: un ingreso pagado de 500 sobre 1000 deja 1500', async () => {
    const p = await crearPersona(app, db, 1000);
    await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      movimiento: 500,
    });
    expect(await saldoDe(db, p.cuentaId)).toBe(1500);
  });

  it('AC-03.1: un egreso pagado descuenta y uno pendiente no', async () => {
    const pagado = await crearPersona(app, db);
    await alta(pagado);
    expect(await saldoDe(db, pagado.cuentaId)).toBe(400);

    const pendiente = await crearPersona(app, db);
    await alta(pendiente, { estado: PENDIENTE });
    expect(await saldoDe(db, pendiente.cuentaId)).toBe(500);
  });

  it('AC-03.2: pasar a pagado descuenta una sola vez', async () => {
    const p = await crearPersona(app, db);
    const id = await alta(p, { estado: PENDIENTE });
    await Promise.all([
      p.put(`/movimientos/${id}`, { estado: PAGADO }).expect(200),
      p.put(`/movimientos/${id}`, { estado: PAGADO }).expect(200),
    ]);
    expect(await saldoDe(db, p.cuentaId)).toBe(400);
  });

  it('AC-03.3: editar el importe ajusta la diferencia', async () => {
    const p = await crearPersona(app, db);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { movimiento: 150 }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(350);
  });

  it('AC-03.3: cambiar de cuenta mueve el saldo de ambas', async () => {
    const p = await crearPersona(app, db);
    const otra = await crearCuenta(db, p.id, 1000);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { cuenta_id: otra.id }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
    expect(await saldoDe(db, otra.id)).toBe(900);
  });

  it('AC-03.3: editar tipo exige una categoría del mismo tipo', async () => {
    const p = await crearPersona(app, db);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { tipo: 'Ingreso' }).expect(400);
    expect(await saldoDe(db, p.cuentaId)).toBe(400);
  });

  it('AC-03.4: borrar revierte y restaurar reaplica, una sola vez', async () => {
    const p = await crearPersona(app, db);
    const id = await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      movimiento: 200,
    });
    await p.delete(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
    await p.delete(`/movimientos/${id}`).expect(404);
    await p.post(`/movimientos/${id}`).expect(200);
    await p.post(`/movimientos/${id}`).expect(400);
    expect(await saldoDe(db, p.cuentaId)).toBe(700);
  });

  it('altas simultáneas no pierden importes', async () => {
    const p = await crearPersona(app, db);
    await Promise.all(
      Array.from({ length: 10 }, () =>
        p.post('/movimientos', mov(p, { movimiento: 10.1 })).expect(201),
      ),
    );
    expect(await saldoDe(db, p.cuentaId)).toBe(399);
  });

  it('si falla el ajuste de saldo no queda el movimiento', async () => {
    const p = await crearPersona(app, db);
    // El saldo resultante desborda numeric(18,2) dentro del disparador.
    await db.query(
      'UPDATE cuentas SET saldo_inicial = 9999999999999999 WHERE id = $1',
      [p.cuentaId],
    );
    await p
      .post(
        '/movimientos',
        mov(p, {
          tipo: 'Ingreso',
          categoria_id: p.ingresoId,
          movimiento: 1,
        }),
      )
      .expect(500);
    expect(
      await db
        .getRepository('MovimientoEntity')
        .count({ where: { usuario: { id: p.id } } }),
    ).toBe(0);
  });

  it('el listado refleja el cambio de inmediato', async () => {
    const p = await crearPersona(app, db);
    const vacio = await p.get('/movimientos?page=1&limit=10').expect(200);
    expect(vacio.body.data.movimientos).toHaveLength(0);
    await alta(p);
    const lleno = await p.get('/movimientos?page=1&limit=10').expect(200);
    expect(lleno.body.data.movimientos).toHaveLength(1);
  });
});
