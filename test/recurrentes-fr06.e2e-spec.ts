import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearPersona } from './support/app';
import { crearRecurrente } from './support/recurrentes';
import { RecurrenteMensaje } from '@/api/recurrentes/messages/recurrente.message';

// FR-06 Ingresos y gastos recurrentes (issue #40), nivel HTTP: códigos exactos
// y forma de la respuesta. Pruebas escritas antes del código: deben fallar
// hasta que existan las rutas /api/recurrentes.
// Supuestos: envelope { data }, campos snake_case, 404 para plantillas ajenas
// (no se revela que existen), 400 para cuenta o categoría de otro usuario
// (decisión propuesta), POST /api/recurrentes/generar ejecuta "hoy" (manual).

describe('FR-06 Recurrentes (HTTP)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const cuerpo = (p: Awaited<ReturnType<typeof crearPersona>>, extra = {}) => ({
    concepto: 'Netflix',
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

  it('POST /recurrentes con datos válidos responde 201 solo con el mensaje (como cuentas y categorías)', async () => {
    const p = await crearPersona(app, db);
    const res = await p.post('/recurrentes', cuerpo(p));

    expect(res.status).toBe(201);
    expect(res.body.data).toBe(RecurrenteMensaje.CREADA);
    const lista = await p.get('/recurrentes');
    expect(lista.body.data.recurrentes).toHaveLength(1);
    expect(lista.body.data.recurrentes[0].frecuencia).toBe('mensual');
  });

  it('AC-06.6: importe 0 responde 400 y nombra el campo importe', async () => {
    const p = await crearPersona(app, db);
    const res = await p.post('/recurrentes', cuerpo(p, { importe: 0 }));

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('importe');
  });

  it('AC-06.6: fecha_fin anterior a fecha_inicio responde 400 y nombra fecha_fin', async () => {
    const p = await crearPersona(app, db);
    const res = await p.post(
      '/recurrentes',
      cuerpo(p, { fecha_fin: '2026-12-31' }),
    );

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('fecha_fin');
  });

  it('AC-06.8: semanal con día 8 responde 400 y nombra dia_ejecucion', async () => {
    const p = await crearPersona(app, db);
    const res = await p.post(
      '/recurrentes',
      cuerpo(p, { frecuencia: 'semanal', dia_ejecucion: 8 }),
    );

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('dia_ejecucion');
  });

  it('AC-06.7: cuenta de otro usuario responde 400 y nombra cuenta_id', async () => {
    const dueno = await crearPersona(app, db);
    const otro = await crearPersona(app, db);
    const res = await otro.post(
      '/recurrentes',
      cuerpo(otro, { cuenta_id: dueno.cuentaId }),
    );

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('cuenta_id');
  });

  it('AC-06.7: GET, PUT y DELETE de una plantilla ajena responden 404', async () => {
    const dueno = await crearPersona(app, db);
    const otro = await crearPersona(app, db);
    const id = await crearRecurrente(db, dueno, cuerpo(dueno));

    expect((await otro.get(`/recurrentes/${id}`)).status).toBe(404);
    expect((await otro.put(`/recurrentes/${id}`, { importe: 1 })).status).toBe(
      404,
    );
    expect((await otro.delete(`/recurrentes/${id}`)).status).toBe(404);
  });

  it('PUT pausa la plantilla propia y responde 200 con mensaje (como cuentas y categorías)', async () => {
    const p = await crearPersona(app, db);
    const id = await crearRecurrente(db, p, cuerpo(p));

    const res = await p.put(`/recurrentes/${id}`, { estado: 'pausada' });

    expect(res.status).toBe(200);
    expect(res.body.data).toBe(RecurrenteMensaje.ACTUALIZADA);
    const leida = await p.get(`/recurrentes/${id}`);
    expect(leida.body.data.estado).toBe('pausada');
  });

  it('DELETE borra la plantilla propia (200) y después GET responde 404', async () => {
    const p = await crearPersona(app, db);
    const id = await crearRecurrente(db, p, cuerpo(p));

    const borrado = await p.delete(`/recurrentes/${id}`);
    expect(borrado.status).toBe(200);
    expect(borrado.body.data).toBe(RecurrenteMensaje.BORRADA);
    expect((await p.get(`/recurrentes/${id}`)).status).toBe(404);
  });

  it('POST /recurrentes/generar responde 200 y es idempotente: repetirlo no duplica movimientos', async () => {
    // Plantilla que vence hoy (zona Córdoba): la primera corrida genera exactamente una fila.
    const hoy = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Cordoba',
    }).format(new Date());
    const p = await crearPersona(app, db);
    const id = await crearRecurrente(
      db,
      p,
      cuerpo(p, { dia_ejecucion: Number(hoy.slice(8)), fecha_inicio: hoy }),
    );

    expect((await p.post('/recurrentes/generar')).status).toBe(200);
    expect((await p.post('/recurrentes/generar')).status).toBe(200);

    const [{ total }] = await db.query(
      'SELECT count(*)::int AS total FROM movimientos WHERE recurrente_id = $1',
      [id],
    );
    expect(total).toBe(1);
  });

  it('sin token responde 401 en las rutas de plantillas', async () => {
    const id = randomUUID();
    const anonimo = request(app.getHttpServer());

    expect((await anonimo.get('/recurrentes')).status).toBe(401);
    expect((await anonimo.get(`/recurrentes/${id}`)).status).toBe(401);
  });
});
