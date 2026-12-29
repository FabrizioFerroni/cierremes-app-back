import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearPersona } from './support/app';

// FR-07 presupuestos + FR-11 día de inicio de mes (issue #42). e2e HTTP.
// Con dia_inicio_mes = 5 (PUT /perfil) y presupuesto de categoría X:
//   - presupuesto mes 2026-11-01 cubre 2026-11-05 a 2026-12-04;
//   - presupuesto mes 2026-12-01 cubre 2026-12-05 a 2027-01-04.
//   Un egreso del 3 de dic cuenta en el de noviembre; uno del 5 de dic, en el de diciembre.
// Sin día (o 1): el presupuesto de diciembre cubre todo diciembre (comportamiento actual).
// Falla hasta que la vista/servicio use el día del perfil al crear y listar (Larry).

describe('FR-07 presupuestos con día de inicio de mes (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const nuevaPersona = async () => {
    const p = await crearPersona(app, db);
    await db.query('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  const categoriaNueva = async (usuarioId: string) => {
    const [fila] = await db.query(
      `INSERT INTO categorias (nombre, tipo, color, icono, usuario_id)
       VALUES ('Super FR07 dia', 'Egreso', '#000000', 'pi-tag', $1) RETURNING id`,
      [usuarioId],
    );
    return fila.id as string;
  };

  const egreso = (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    fecha: string,
    importe: number,
    categoriaId: string,
  ) =>
    p.post('/movimientos', {
      tipo: 'Egreso',
      estado: 1,
      fecha,
      concepto: 'Gasto FR-07 día',
      movimiento: importe,
      categoria_id: categoriaId,
      cuenta_id: p.cuentaId,
    });

  const gastadoEn = async (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    mes: string,
    categoriaId: string,
  ) => {
    const res = await p.get(`/presupuestos?mes=${mes}`).expect(200);
    const fila = res.body.data.presupuestos.find(
      (x: { categoria: { id: string } | null }) =>
        x.categoria?.id === categoriaId,
    );
    return fila?.importeGastado as number | undefined;
  };

  it('con día 5, el egreso del 3 de dic cuenta en noviembre y el del 5 de dic en diciembre', async () => {
    const p = await nuevaPersona();
    const cat = await categoriaNueva(p.id);
    await p.put('/perfil', { dia_inicio_mes: 5 }).expect(200);
    await p
      .post('/presupuestos', {
        categoria_id: cat,
        mes: '2026-11-01',
        importe_limite: 500,
      })
      .expect(201);
    await p
      .post('/presupuestos', {
        categoria_id: cat,
        mes: '2026-12-01',
        importe_limite: 500,
      })
      .expect(201);
    await egreso(p, '2026-12-03', 30, cat).expect(201);
    await egreso(p, '2026-12-05', 70, cat).expect(201);

    expect(await gastadoEn(p, '2026-11-01', cat)).toBe(30);
    expect(await gastadoEn(p, '2026-12-01', cat)).toBe(70);
  });

  it('sin día de inicio (día 1), ambos egresos de diciembre cuentan en el presupuesto de diciembre', async () => {
    const p = await nuevaPersona();
    const cat = await categoriaNueva(p.id);
    await p
      .post('/presupuestos', {
        categoria_id: cat,
        mes: '2026-12-01',
        importe_limite: 500,
      })
      .expect(201);
    await egreso(p, '2026-12-03', 30, cat).expect(201);
    await egreso(p, '2026-12-05', 70, cat).expect(201);

    expect(await gastadoEn(p, '2026-12-01', cat)).toBe(100);
  });
});
