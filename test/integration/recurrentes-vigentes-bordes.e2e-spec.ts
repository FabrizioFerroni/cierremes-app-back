import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';
import { crearRecurrente } from '../support/recurrentes';
import { RecurrenteInterfaceRepository } from '@/api/recurrentes/repository/recurrente.interface.repository';

// FR-06: casos de borde de plantillasActivas (vista vw_recurrentes_vigentes).
// Límites de fecha inclusivos y cuenta borrada (no archivada).
describe('FR-06 Recurrentes: vigentes, casos de borde (integración)', () => {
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

  it('fecha_fin igual al inicio del rango cuenta como vigente', async () => {
    const p = await crearPersona(app, db);
    const enLimite = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_fin: '2028-03-01' }),
    );
    const fueraDeRango = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_fin: '2028-02-29' }),
    );

    const ids = await activas(p, '2028-03-01', '2028-03-31');
    expect(ids).toContain(enLimite);
    expect(ids).not.toContain(fueraDeRango);
  });

  it('fecha_inicio igual al fin del rango cuenta como vigente', async () => {
    const p = await crearPersona(app, db);
    const enLimite = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_inicio: '2028-03-31', dia_ejecucion: 31 }),
    );
    const fueraDeRango = await crearRecurrente(
      db,
      p,
      cuerpo(p, { fecha_inicio: '2028-04-01', dia_ejecucion: 1 }),
    );

    const ids = await activas(p, '2028-03-01', '2028-03-31');
    expect(ids).toContain(enLimite);
    expect(ids).not.toContain(fueraDeRango);
  });

  it('excluye la plantilla cuya cuenta fue borrada (no archivada)', async () => {
    const p = await crearPersona(app, db);
    const cuentaBorrada = await crearCuenta(db, p.id, 0);
    const normal = await crearRecurrente(db, p, cuerpo(p));
    const enCuentaBorrada = await crearRecurrente(
      db,
      p,
      cuerpo(p, { cuenta_id: cuentaBorrada.id }),
    );
    await db.query('UPDATE cuentas SET deleted_at = now() WHERE id = $1', [
      cuentaBorrada.id,
    ]);

    const ids = await activas(p, '2028-01-01', '2028-12-31');
    expect(ids).toContain(normal);
    expect(ids).not.toContain(enCuentaBorrada);
  });
});
