import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

// FR-06: el listado es paginado como cuentas y categorías: { recurrentes, meta }.
describe('FR-06 Recurrentes: listado paginado (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const cuerpo = (p: Persona, concepto: string) => ({
    concepto,
    tipo: 'Egreso',
    importe: 100,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    frecuencia: 'mensual',
    dia_ejecucion: 5,
    fecha_inicio: '2028-01-01',
    estado: 'activa',
  });

  const conPlantillas = async (cantidad: number) => {
    const p = await crearPersona(app, db);
    for (let i = 1; i <= cantidad; i++) {
      const res = await p.post('/recurrentes', cuerpo(p, `Gasto ${i}`));
      expect(res.status).toBe(201);
    }
    return p;
  };

  it('sin plantillas responde recurrentes vacío y meta con total 0', async () => {
    const p = await crearPersona(app, db);
    const res = await p.get('/recurrentes');
    expect(res.status).toBe(200);
    expect(res.body.data.recurrentes).toEqual([]);
    expect(res.body.data.meta).toMatchObject({
      totalItems: 0,
      currentPage: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it('pagina con page y limit, ordenado por fecha de inicio y concepto', async () => {
    const p = await conPlantillas(5);

    const primera = await p.get('/recurrentes?page=1&limit=2');
    expect(primera.status).toBe(200);
    expect(
      primera.body.data.recurrentes.map(
        (r: { concepto: string }) => r.concepto,
      ),
    ).toEqual(['Gasto 1', 'Gasto 2']);
    expect(primera.body.data.meta).toMatchObject({
      itemsPerPage: 2,
      totalItems: 5,
      currentPage: 1,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const ultima = await p.get('/recurrentes?page=3&limit=2');
    expect(
      ultima.body.data.recurrentes.map((r: { concepto: string }) => r.concepto),
    ).toEqual(['Gasto 5']);
    expect(ultima.body.data.meta).toMatchObject({
      currentPage: 3,
      hasNextPage: false,
      hasPreviousPage: true,
    });
  });

  it('por defecto usa el tamaño de página de recurrentes', async () => {
    const p = await conPlantillas(3);
    const res = await p.get('/recurrentes');
    expect(res.body.data.recurrentes).toHaveLength(3);
    expect(res.body.data.meta.itemsPerPage).toBe(20);
  });

  it('solo lista las plantillas del usuario', async () => {
    const a = await conPlantillas(2);
    const b = await conPlantillas(1);
    expect((await a.get('/recurrentes')).body.data.meta.totalItems).toBe(2);
    expect((await b.get('/recurrentes')).body.data.meta.totalItems).toBe(1);
  });

  it('un limit o page fuera de rango se rechaza con 400', async () => {
    const p = await crearPersona(app, db);
    expect((await p.get('/recurrentes?limit=0')).status).toBe(400);
    expect((await p.get('/recurrentes?page=0')).status).toBe(400);
  });

  it('cada elemento mantiene la forma de la plantilla (11 claves)', async () => {
    const p = await conPlantillas(1);
    const [r] = (await p.get('/recurrentes')).body.data.recurrentes;
    expect(Object.keys(r).sort()).toEqual(
      [
        'categoriaId',
        'concepto',
        'cuentaId',
        'diaEjecucion',
        'estado',
        'fechaFin',
        'fechaInicio',
        'frecuencia',
        'id',
        'importe',
        'tipo',
      ].sort(),
    );
  });
});
