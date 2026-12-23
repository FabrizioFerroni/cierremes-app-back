import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';
import { RecurrentesService } from '@/api/recurrentes/service/recurrentes.service';

// FR-06 Ingresos y gastos recurrentes (issue #40), nivel integración: API +
// base temporal. Pruebas escritas antes del código: deben fallar hasta que
// exista el módulo recurrentes, la migración de plantillas y el generador.
// Contrato supuesto: RecurrentesService.generar('YYYY-MM-DD') es lo que corre
// la tarea diaria para "hoy" (idempotente). Las pruebas simulan días sueltos.
// Decisiones tomadas (ver propuesta_fr06_recurrentes.md): la primera corrida
// genera solo la ocurrencia de hoy; 29/02 anual cae el 28/02 en no bisiestos;
// cuenta archivada se salta sin reintento para esa ocurrencia.
// AC-06.x sin prueba aquí: AC-06.6 y 06.7 validación y ownership están en unitario/e2e.

const ZONA_FECHA = (fecha: string) => new Date(`${fecha}T12:00:00Z`);

const dias = (desde: string, hasta: string): string[] => {
  const salida: string[] = [];
  for (
    let d = ZONA_FECHA(desde);
    d <= ZONA_FECHA(hasta);
    d = new Date(d.getTime() + 86_400_000)
  ) {
    salida.push(d.toISOString().slice(0, 10));
  }
  return salida;
};

describe('FR-06 Recurrentes (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const servicio = () => app.get(RecurrentesService);

  /** Corre la generación como lo haría la tarea diaria, un día por vez. */
  const correrDias = async (desde: string, hasta: string) => {
    for (const dia of dias(desde, hasta)) {
      await servicio().generar(dia);
    }
  };

  const plantilla = (p: Persona, extra: Record<string, unknown> = {}) => ({
    concepto: 'Alquiler',
    tipo: 'Egreso',
    importe: 1000,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    frecuencia: 'mensual',
    dia_ejecucion: 5,
    fecha_inicio: '2027-01-01',
    estado: 'activa',
    ...extra,
  });

  const crear = async (p: Persona, extra: Record<string, unknown> = {}) => {
    const res = await p.post('/recurrentes', plantilla(p, extra));
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };

  /** Movimientos generados por la plantilla, con su fecha de ocurrencia. */
  const generados = (recurrenteId: string) =>
    db.query(
      `SELECT recurrente_fecha::text AS fecha, estado, importe
         FROM movimientos
        WHERE recurrente_id = $1
        ORDER BY recurrente_fecha`,
      [recurrenteId],
    ) as Promise<{ fecha: string; estado: number; importe: string }[]>;

  it('AC-06.1: una plantilla mensual del día 5 crea exactamente un movimiento pendiente por mes', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p);

    await correrDias('2027-01-01', '2027-03-31');

    const filas = await generados(id);
    expect(filas.map((f) => f.fecha)).toEqual([
      '2027-01-05',
      '2027-02-05',
      '2027-03-05',
    ]);
    expect(filas.every((f) => f.estado === 0)).toBe(true); // Pendiente
  });

  it('AC-06.2: ejecutar la generación dos veces el mismo día deja un solo movimiento', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p);

    await servicio().generar('2027-01-05');
    await servicio().generar('2027-01-05');
    await correrDias('2027-01-01', '2027-01-31');

    expect(await generados(id)).toHaveLength(1);
  });

  it('AC-06.3: pausar evita nuevas generaciones y conserva las anteriores', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p);
    await correrDias('2027-01-01', '2027-02-28');
    expect(await generados(id)).toHaveLength(2);

    const pausa = await p.put(`/recurrentes/${id}`, { estado: 'pausada' });
    expect(pausa.status).toBe(200);
    await correrDias('2027-03-01', '2027-04-30');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-05',
      '2027-02-05',
    ]);
  });

  it('AC-06.3: reanudar continúa desde la próxima fecha, sin rellenar los meses pausados', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p);
    await correrDias('2027-01-01', '2027-01-31');
    await p.put(`/recurrentes/${id}`, { estado: 'pausada' });
    await correrDias('2027-02-01', '2027-03-31');
    await p.put(`/recurrentes/${id}`, { estado: 'activa' });
    await correrDias('2027-04-01', '2027-05-31');

    // Pausada en febrero y marzo no genera; al reanudar sigue desde la próxima
    // fecha (abril), sin rellenar los meses pausados.
    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-05',
      '2027-04-05',
      '2027-05-05',
    ]);
  });

  it('AC-06.4: editar el importe no modifica movimientos de meses ya generados', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p, { importe: 1000 });
    await correrDias('2027-01-01', '2027-02-28');

    const put = await p.put(`/recurrentes/${id}`, { importe: 1500 });
    expect(put.status).toBe(200);
    await correrDias('2027-03-01', '2027-03-31');

    const filas = await generados(id);
    expect(filas.map((f) => [f.fecha, Number(f.importe)])).toEqual([
      ['2027-01-05', 1000],
      ['2027-02-05', 1000],
      ['2027-03-05', 1500],
    ]);
  });

  it('AC-06.5: una plantilla del día 31 genera en febrero el último día del mes', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p, { dia_ejecucion: 31 });

    await correrDias('2027-01-01', '2027-03-31');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
  });

  it('decisión de primera corrida: genera solo la ocurrencia de hoy, sin meses anteriores', async () => {
    const p = await crearPersona(app, db);
    const dia5 = await crear(p, {
      fecha_inicio: '2027-01-01',
      dia_ejecucion: 5,
    });
    const dia10 = await crear(p, {
      fecha_inicio: '2027-01-01',
      dia_ejecucion: 10,
    });

    await servicio().generar('2027-03-10');

    expect(await generados(dia5)).toHaveLength(0);
    expect((await generados(dia10)).map((f) => f.fecha)).toEqual([
      '2027-03-10',
    ]);
  });

  it('AC-06.6 (vigencia): después de fecha_fin no hay ocurrencias', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p, { fecha_fin: '2027-02-10' });

    await correrDias('2027-01-01', '2027-04-30');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-05',
      '2027-02-05',
    ]);
  });

  it('AC-06.8: semanal con día 3 (miércoles) genera cada 7 días', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p, {
      frecuencia: 'semanal',
      dia_ejecucion: 3,
      fecha_inicio: '2027-01-01',
    });

    await correrDias('2027-01-01', '2027-01-20');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-06',
      '2027-01-13',
      '2027-01-20',
    ]);
  });

  it('AC-06.8: anual con inicio el 29/02 de 2028 genera el 28/02 en 2029 (no bisiesto)', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p, {
      frecuencia: 'anual',
      dia_ejecucion: 29,
      fecha_inicio: '2028-02-29',
    });

    await correrDias('2028-02-29', '2028-02-29');
    await correrDias('2029-01-01', '2029-03-31');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2028-02-29',
      '2029-02-28',
    ]);
  });

  it('AC-06.9: borrar la plantilla conserva los movimientos ya generados y no genera más', async () => {
    const p = await crearPersona(app, db);
    const id = await crear(p);
    await correrDias('2027-01-01', '2027-02-28');
    expect(await generados(id)).toHaveLength(2);

    const borrado = await p.delete(`/recurrentes/${id}`);
    expect(borrado.status).toBe(200);
    await correrDias('2027-03-01', '2027-05-31');

    expect((await generados(id)).map((f) => f.fecha)).toEqual([
      '2027-01-05',
      '2027-02-05',
    ]);
    const [fila] = await db.query(
      'SELECT deleted_at FROM recurrentes WHERE id = $1',
      [id],
    );
    expect(fila.deleted_at).not.toBeNull();
  });

  it('AC-06.10: una cuenta archivada se salta sin fallar el lote y sin reintentar esa ocurrencia', async () => {
    const p = await crearPersona(app, db);
    const archivada = await crearCuenta(db, p.id, 0);
    const enArchivada = await crear(p, { cuenta_id: archivada.id });
    const normal = await crear(p);

    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      archivada.id,
    ]);
    await expect(correrDias('2027-01-01', '2027-01-05')).resolves.not.toThrow();

    expect(await generados(enArchivada)).toHaveLength(0);
    expect((await generados(normal)).map((f) => f.fecha)).toEqual([
      '2027-01-05',
    ]);

    await db.query('UPDATE cuentas SET archivada_en = NULL WHERE id = $1', [
      archivada.id,
    ]);
    await correrDias('2027-01-06', '2027-02-05');

    expect((await generados(enArchivada)).map((f) => f.fecha)).toEqual([
      '2027-02-05',
    ]);
  });
});
