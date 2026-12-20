import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from './support/app';

// FR-03 (issue #34), flujos HTTP completos. Escritos antes del código.
const PAGADO = 1;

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

  // AC-03.7 también pide que el export muestre la contraparte. No hay ruta de
  // export de movimientos en el código: falta definirla antes de probarla.
  it.todo(
    'AC-03.7: el export de movimientos incluye la contraparte (falta la ruta de export)',
  );
});
