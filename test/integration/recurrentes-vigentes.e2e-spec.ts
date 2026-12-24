import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';
import { crearRecurrente } from '../support/recurrentes';
import { RecurrenteInterfaceRepository } from '@/api/recurrentes/repository/recurrente.interface.repository';

// FR-06: las reglas de vigencia viven en la vista vw_recurrentes_vigentes y
// plantillasActivas devuelve las mismas plantillas que antes.
describe('FR-06 Recurrentes: vista de vigentes (integración)', () => {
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

  const activas = (p: Persona, desde: string, hasta: string) =>
    app
      .get(RecurrenteInterfaceRepository)
      .enTransaccion((tx) => tx.plantillasActivas(desde, hasta, p.id))
      .then((lista) => lista.map((r) => r.id));

  it('la vista expone las 11 columnas de la plantilla', async () => {
    const columnas: { column_name: string }[] = await db.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'vw_recurrentes_vigentes'
        ORDER BY column_name`,
    );
    expect(columnas.map((c) => c.column_name)).toEqual(
      [
        'categoria_id',
        'concepto',
        'cuenta_id',
        'dia_ejecucion',
        'fecha_fin',
        'fecha_inicio',
        'frecuencia',
        'id',
        'importe',
        'tipo',
        'usuario_id',
      ].sort(),
    );
  });

  it('devuelve las activas y excluye pausadas, borradas y con cuenta o categoría archivada', async () => {
    const p = await crearPersona(app, db);
    const cuentaVieja = await crearCuenta(db, p.id, 0);
    const categoriaVieja = await db
      .getRepository('CategoriaEntity')
      .save({ nombre: 'Vieja', tipo: 'Egreso', usuario: { id: p.id } });

    const activa = await crearRecurrente(db, p, cuerpo(p));
    const pausada = await crearRecurrente(
      db,
      p,
      cuerpo(p, { estado: 'pausada' }),
    );
    const borrada = await crearRecurrente(db, p, cuerpo(p));
    const enCuenta = await crearRecurrente(
      db,
      p,
      cuerpo(p, { cuenta_id: cuentaVieja.id }),
    );
    const enCategoria = await crearRecurrente(
      db,
      p,
      cuerpo(p, { categoria_id: categoriaVieja.id }),
    );
    await db.query('UPDATE recurrentes SET deleted_at = now() WHERE id = $1', [
      borrada,
    ]);
    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      cuentaVieja.id,
    ]);
    await db.query('UPDATE categorias SET archivada_en = now() WHERE id = $1', [
      categoriaVieja.id,
    ]);

    const ids = await activas(p, '2028-01-01', '2028-12-31');
    expect(ids).toEqual([activa]);
    expect(ids).not.toContain(pausada);
    expect(ids).not.toContain(enCuenta);
    expect(ids).not.toContain(enCategoria);
  });

  it('filtra por rango de fechas y por usuario, ordenado por id', async () => {
    const p = await crearPersona(app, db);
    const otra = await crearPersona(app, db);
    const a = await crearRecurrente(db, p, cuerpo(p));
    const b = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_fin: '2028-02-15' }),
    );
    const futura = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_inicio: '2029-01-01' }),
    );
    await crearRecurrente(db, otra, cuerpo(otra));

    expect(await activas(p, '2028-03-01', '2028-03-31')).toEqual([a]);
    expect(await activas(p, '2028-02-01', '2028-02-28')).toEqual([a, b].sort());
    expect(await activas(p, '2029-01-01', '2029-01-31')).toEqual(
      [a, futura].sort(),
    );
  });
});
