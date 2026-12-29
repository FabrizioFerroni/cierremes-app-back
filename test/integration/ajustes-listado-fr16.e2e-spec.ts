import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';

// FR-16 (issue #39), listado: GET /cuentas/:cuentaId/ajustes devuelve solo los ajustes vigentes
// de esa cuenta del usuario autenticado. Contrato supuesto (pendiente de confirmar con Jensen):
//  - respuesta 200 con data.ajustes: [{ id, cuenta_id, importe, direccion, fecha, motivo, nota }]
//  - ajustes borrados lógicamente y ajustes de otra cuenta no aparecen.
const FECHA = '2026-03-10';
const MOTIVO = 'Corrección por arqueo';

describe('Listado de ajustes de saldo (FR-16, integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it('lista solo los ajustes vigentes de la cuenta pedida', async () => {
    const p = await crearPersona(app, db, 500);
    const otra = await crearCuenta(db, p.id, 500);
    await p
      .post('/ajustes', {
        cuenta_id: p.cuentaId,
        importe: 50,
        direccion: 'disminuir',
        fecha: FECHA,
        motivo: MOTIVO,
      })
      .expect(201);
    await p
      .post('/ajustes', {
        cuenta_id: p.cuentaId,
        importe: 25,
        direccion: 'aumentar',
        fecha: FECHA,
        motivo: MOTIVO,
      })
      .expect(201);
    await p
      .post('/ajustes', {
        cuenta_id: otra.id,
        importe: 10,
        direccion: 'aumentar',
        fecha: FECHA,
        motivo: MOTIVO,
      })
      .expect(201);
    const res = await p.get(`/cuentas/${p.cuentaId}/ajustes`);
    expect(res.status).toBe(200);
    const ajustes = res.body.data.ajustes;
    expect(ajustes).toHaveLength(2);
    expect(
      ajustes.every((a: { cuenta_id: string }) => a.cuenta_id === p.cuentaId),
    ).toBe(true);
    expect(
      ajustes.map((a: { importe: number }) => Number(a.importe)).sort(),
    ).toEqual([25, 50]);
  });

  it('no lista un ajuste borrado lógicamente', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/ajustes', {
        cuenta_id: p.cuentaId,
        importe: 50,
        direccion: 'disminuir',
        fecha: FECHA,
        motivo: MOTIVO,
      })
      .expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM ajustes_saldo WHERE usuario_id = $1',
      [p.id],
    );
    await p.delete(`/ajustes/${id}`).expect(200);
    const res = await p.get(`/cuentas/${p.cuentaId}/ajustes`);
    expect(res.status).toBe(200);
    expect(res.body.data.ajustes).toHaveLength(0);
  });

  it('responde 404 si la cuenta es de otro usuario o no existe', async () => {
    const p = await crearPersona(app, db, 500);
    const q = await crearPersona(app, db, 500);
    await p.get(`/cuentas/${q.cuentaId}/ajustes`).expect(404);
    await p
      .get('/cuentas/11111111-1111-4111-8111-111111111111/ajustes')
      .expect(404);
  });

  it('responde 400 si el id de cuenta no es UUID', async () => {
    const p = await crearPersona(app, db, 500);
    await p.get('/cuentas/abc/ajustes').expect(400);
  });
});
