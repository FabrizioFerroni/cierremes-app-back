import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';
import { ID_PROCESO_RECURRENTES } from '@/api/recurrentes/domain/proceso';
import { RecurrentesService } from '@/api/recurrentes/service/recurrentes.service';

// FR-06: reglas del servicio que las pruebas de aceptación no cubren.
describe('FR-06 Recurrentes: reglas del servicio (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const cuerpo = (p: Persona, extra: Record<string, unknown> = {}) => ({
    concepto: 'Gimnasio',
    tipo: 'Egreso',
    importe: 800,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    frecuencia: 'mensual',
    dia_ejecucion: 5,
    fecha_inicio: '2028-01-01',
    estado: 'activa',
    ...extra,
  });
  const generados = (id: string) =>
    db.query(
      `SELECT id, recurrente_fecha::text AS fecha, estado, fecha::text AS mov_fecha
         FROM movimientos WHERE recurrente_id = $1 ORDER BY recurrente_fecha`,
      [id],
    ) as Promise<
      { id: string; fecha: string; estado: number; mov_fecha: string }[]
    >;

  it('una categoría de otro tipo se rechaza con 400 sobre categoria_id', async () => {
    const p = await crearPersona(app, db);
    const res = await p.post(
      '/recurrentes',
      cuerpo(p, { categoria_id: p.ingresoId }),
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('categoria_id');
  });

  it('una categoría de sistema (Transferencia) no se acepta en una plantilla', async () => {
    const p = await crearPersona(app, db);
    const [{ usuario_id }] = await db.query(
      'SELECT usuario_id FROM cuentas WHERE id = $1',
      [p.cuentaId],
    );
    await db.query('SELECT crear_categorias_sistema($1)', [usuario_id]);
    const [{ id }] = await db.query(
      `SELECT id FROM categorias
        WHERE usuario_id = $1 AND clave_sistema = 'transferencia_terceros'`,
      [usuario_id],
    );
    const res = await p.post('/recurrentes', cuerpo(p, { categoria_id: id }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('categoria_id');
  });

  it('al editar se valida la plantilla completa: pasar a anual con otro día es 400', async () => {
    const p = await crearPersona(app, db);
    const id = (await p.post('/recurrentes', cuerpo(p))).body.data.id;
    const res = await p.put(`/recurrentes/${id}`, { frecuencia: 'anual' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('dia_ejecucion');
  });

  it('la generación manual solo toca las plantillas del propio usuario', async () => {
    const hoy = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Cordoba',
    }).format(new Date());
    const propia = await crearPersona(app, db);
    const ajena = await crearPersona(app, db);
    const dia = { dia_ejecucion: Number(hoy.slice(8)), fecha_inicio: hoy };
    const idPropia = (await propia.post('/recurrentes', cuerpo(propia, dia)))
      .body.data.id;
    const idAjena = (await ajena.post('/recurrentes', cuerpo(ajena, dia))).body
      .data.id;

    const res = await propia.post('/recurrentes/generar');

    expect(res.status).toBe(200);
    expect(await generados(idPropia)).toHaveLength(1);
    expect(await generados(idAjena)).toHaveLength(0);
  });

  it('mover la fecha del pendiente no hace que se regenere la ocurrencia', async () => {
    const p = await crearPersona(app, db);
    const id = (await p.post('/recurrentes', cuerpo(p))).body.data.id;
    await app.get(RecurrentesService).generar('2028-03-05');
    const [mov] = await generados(id);
    expect(mov.estado).toBe(0);

    const edicion = await p.put(`/movimientos/${mov.id}`, {
      fecha: '2028-03-04',
    });
    expect(edicion.status).toBe(200);
    await app.get(RecurrentesService).generar('2028-03-05');

    const filas = await generados(id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      fecha: '2028-03-05',
      mov_fecha: '2028-03-04',
      estado: 0,
    });
  });

  it('una categoría archivada se salta sin fallar el lote', async () => {
    const p = await crearPersona(app, db);
    const archivada = await db
      .getRepository('CategoriaEntity')
      .save({ nombre: 'Vieja', tipo: 'Egreso', usuario: { id: p.id } });
    const idArchivada = (
      await p.post('/recurrentes', cuerpo(p, { categoria_id: archivada.id }))
    ).body.data.id;
    const idNormal = (await p.post('/recurrentes', cuerpo(p))).body.data.id;
    await db.query('UPDATE categorias SET archivada_en = now() WHERE id = $1', [
      archivada.id,
    ]);

    await expect(
      app.get(RecurrentesService).generar('2028-04-05'),
    ).resolves.toBeDefined();

    expect(await generados(idArchivada)).toHaveLength(0);
    expect(await generados(idNormal)).toHaveLength(1);
  });
  it('procesos_recurrentes usa un id uuid fijo y admite una sola fila', async () => {
    const [col] = await db.query(
      `SELECT data_type FROM information_schema.columns
        WHERE table_name = 'procesos_recurrentes' AND column_name = 'id'`,
    );
    expect(col.data_type).toBe('uuid');
    const filas = await db.query(
      'SELECT id::text AS id FROM procesos_recurrentes',
    );
    expect(filas).toEqual([{ id: ID_PROCESO_RECURRENTES }]);
    await expect(
      db.query(
        'INSERT INTO procesos_recurrentes (id) VALUES (gen_random_uuid())',
      ),
    ).rejects.toThrow();
  });
});
