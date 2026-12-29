import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// FR-04 AC-04.6 (issue #37). Pruebas escritas antes del código: deben fallar
// hasta que GET /movimientos/mensual use el día de inicio de mes del perfil (FR-11).
const PAGADO = 1;
const RUTA = '/movimientos/mensual';

describe('FR-04 AC-04.6 inicio de mes del perfil (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  /** Alta por la API; devuelve el id de la fila creada. */
  const alta = async (p: Persona, extra: Record<string, unknown>) => {
    const base = {
      tipo: 'Egreso',
      estado: PAGADO,
      fecha: '2026-12-01',
      concepto: 'concepto',
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: p.cuentaId,
    };
    await p.post('/movimientos', { ...base, ...extra }).expect(201);
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila.id as string;
  };

  const mensual = async (p: Persona, mes: string) =>
    (await p.get(`${RUTA}?mes=${mes}&limit=50`).expect(200)).body.data;

  const ids = (r: { movimientos: { id: string }[] }) =>
    r.movimientos.map((m) => m.id);

  /** Movimientos alrededor de los bordes de "5 nov – 4 dic" y del mes calendario. */
  const cargarBordes = async (p: Persona) => ({
    nov4: await alta(p, { fecha: '2026-11-04', movimiento: 1 }),
    nov5: await alta(p, { fecha: '2026-11-05', movimiento: 2 }),
    dic4: await alta(p, { fecha: '2026-12-04', movimiento: 4 }),
    dic5: await alta(p, { fecha: '2026-12-05', movimiento: 8 }),
  });

  it('AC-04.6: con inicio el día 5, mes=2026-12 va del 5 nov al 4 dic y deja fuera el 5 dic', async () => {
    const p = await crearPersona(app, db, 10000);
    await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);
    const b = await cargarBordes(p);

    const r = await mensual(p, '2026-12');

    expect(r.periodo).toEqual({ desde: '2026-11-05', hasta: '2026-12-04' });
    expect(ids(r)).toEqual(expect.arrayContaining([b.nov5, b.dic4]));
    expect(ids(r)).not.toContain(b.nov4);
    expect(ids(r)).not.toContain(b.dic5);
  });

  it('AC-04.6: el resumen de ese período suma solo los movimientos que le pertenecen', async () => {
    const p = await crearPersona(app, db, 10000);
    await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);
    await cargarBordes(p);

    const r = await mensual(p, '2026-12');

    // Dentro del período: 2 (5 nov) + 4 (4 dic) = 6 de egresos pagados.
    // Fuera: 1 (4 nov) y 8 (5 dic) no cuentan.
    expect(r.resumen.egresosPagados).toBe(6);
  });

  it('AC-04.6: sin día de inicio configurado, queda el mes calendario', async () => {
    const p = await crearPersona(app, db, 10000);
    const b = await cargarBordes(p);

    const r = await mensual(p, '2026-12');

    expect(r.periodo).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(ids(r)).toEqual(expect.arrayContaining([b.dic4, b.dic5]));
    expect(ids(r)).not.toContain(b.nov5);
  });

  it('AC-04.6: al cambiar el día de inicio, la consulta ya cacheada cambia de período', async () => {
    const p = await crearPersona(app, db, 10000);
    await cargarBordes(p);

    const antes = await mensual(p, '2026-12');
    expect(antes.periodo).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });

    await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);
    const despues = await mensual(p, '2026-12');

    expect(despues.periodo).toEqual({
      desde: '2026-11-05',
      hasta: '2026-12-04',
    });
  });
});
