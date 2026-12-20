import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

describe('Borrado definitivo de una cuenta archivada', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const borrar = (p: Persona, id: string, body?: object) => {
    return p.post(`/cuentas/${id}/borrar-definitivo`, body);
  };

  const movimiento = (p: Persona, cuentaId = p.cuentaId) => ({
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto: 'compra',
    movimiento: 100,
    categoria_id: p.egresoId,
    cuenta_id: cuentaId,
  });

  const archivar = (p: Persona) =>
    p.post(`/cuentas/${p.cuentaId}/archivar`).expect(200);

  const contar = async (cuentaId: string) => {
    const [fila] = await db.query(
      `SELECT (SELECT count(*)::int FROM cuentas WHERE id = $1) AS cuentas,
              (SELECT count(*)::int FROM movimientos WHERE cuenta_id = $1) AS movimientos`,
      [cuentaId],
    );
    return fila as { cuentas: number; movimientos: number };
  };

  /** Persona con dos movimientos (uno ya borrado) en una cuenta archivada. */
  const conHistorial = async () => {
    const p = await crearPersona(app, db, 1000);
    await p.post('/movimientos', movimiento(p)).expect(201);
    await p.post('/movimientos', movimiento(p)).expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 LIMIT 1',
      [p.id],
    );
    await p.delete(`/movimientos/${id}`).expect(200);
    await archivar(p);
    return p;
  };

  it('borra cuenta y movimientos (también los borrados) y dice cuántos', async () => {
    const p = await conHistorial();
    const otra = await crearCuenta(db, p.id, 500);
    await p.post('/movimientos', movimiento(p, otra.id)).expect(201);
    await p.get('/cuentas?estado=archivadas').expect(200); // deja caché

    const res = await borrar(p, p.cuentaId, { confirmar: true }).expect(200);

    expect(res.body.data).toEqual({
      message: 'Cuenta eliminada definitivamente',
      movimientos_borrados: 2,
    });
    expect(await contar(p.cuentaId)).toEqual({ cuentas: 0, movimientos: 0 });
    expect(await contar(otra.id)).toEqual({ cuentas: 1, movimientos: 1 });
    expect(await saldoDe(db, otra.id)).toBe(400);
    const lista = await p.get('/cuentas?estado=archivadas').expect(200);
    expect(lista.body.data.cuentas).toHaveLength(0);
  });

  it('una cuenta archivada sin movimientos devuelve 0', async () => {
    const p = await crearPersona(app, db);
    await archivar(p);
    const res = await borrar(p, p.cuentaId, { confirmar: true }).expect(200);
    expect(res.body.data.movimientos_borrados).toBe(0);
  });

  it('una cuenta activa responde 400 y pide archivarla', async () => {
    const p = await crearPersona(app, db);
    await p.post('/movimientos', movimiento(p)).expect(201);
    const res = await borrar(p, p.cuentaId, { confirmar: true }).expect(400);
    expect(res.body.message.message).toBe(
      'La cuenta está activa. Archivala antes de eliminarla definitivamente.',
    );
    expect(await contar(p.cuentaId)).toEqual({ cuentas: 1, movimientos: 1 });
  });

  it.each([
    ['sin body', undefined],
    ['body vacío', {}],
    ['false', { confirmar: false }],
    ['texto "true"', { confirmar: 'true' }],
    ['texto "false"', { confirmar: 'false' }],
    ['número 1', { confirmar: 1 }],
  ])('sin confirmación explícita (%s) responde 400', async (_, body) => {
    const p = await conHistorial();
    const res = await borrar(p, p.cuentaId, body).expect(400);
    expect(JSON.stringify(res.body.message.message)).toContain('confirmar');
    expect(await contar(p.cuentaId)).toEqual({ cuentas: 1, movimientos: 2 });
  });

  it('la cuenta de otro usuario o inexistente responde 404', async () => {
    const dueno = await conHistorial();
    const ajeno = await crearPersona(app, db);
    await borrar(ajeno, dueno.cuentaId, { confirmar: true }).expect(404);
    await borrar(ajeno, randomUUID(), { confirmar: true }).expect(404);
    expect(await contar(dueno.cuentaId)).toEqual({
      cuentas: 1,
      movimientos: 2,
    });
  });

  it('sin sesión responde 401', async () => {
    await request(app.getHttpServer())
      .post(`/cuentas/${randomUUID()}/borrar-definitivo`)
      .send({ confirmar: true })
      .expect(401);
  });

  it('la ruta anterior (DELETE .../definitivo) ya no existe', async () => {
    const p = await conHistorial();
    await p
      .delete(`/cuentas/${p.cuentaId}/definitivo`)
      .send({ confirmar: true })
      .expect(404);
    expect(await contar(p.cuentaId)).toEqual({ cuentas: 1, movimientos: 2 });
  });

  it('los triggers de la 005 están activos durante el borrado', async () => {
    const filas = await db.query(
      `SELECT tgname FROM pg_trigger
        WHERE tgname IN ('trg_movimientos_cuenta_no_borrada',
                         'trg_cuentas_no_borrar_con_movimientos')
          AND tgenabled = 'O'`,
    );
    expect(filas).toHaveLength(2);
  });

  it('si falla el borrado de la cuenta, los movimientos siguen ahí', async () => {
    const p = await conHistorial();
    await db.query(`
      CREATE FUNCTION falla_borrado() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'fallo forzado'; END $$;
      CREATE TRIGGER falla_borrado BEFORE DELETE ON cuentas
        FOR EACH ROW EXECUTE FUNCTION falla_borrado();`);
    try {
      await borrar(p, p.cuentaId, { confirmar: true }).expect(500);
    } finally {
      await db.query(
        'DROP TRIGGER falla_borrado ON cuentas; DROP FUNCTION falla_borrado()',
      );
    }
    expect(await contar(p.cuentaId)).toEqual({ cuentas: 1, movimientos: 2 });
  });

  // Con la 008 la base rechaza (CM007) todo movimiento nuevo en una cuenta archivada.
  it('una cuenta archivada no admite movimientos nuevos (CM007)', async () => {
    const p = await conHistorial();
    const otra = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await otra.connect();
    try {
      await otra.query('BEGIN');
      await expect(
        otra.query(
          `INSERT INTO movimientos
             (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
           VALUES ('Egreso', 1, '2026-12-01', 'compra', 100, $1, $2, $3)`,
          [p.egresoId, p.cuentaId, p.id],
        ),
      ).rejects.toThrow(/cuenta está archivada/);
      await otra.query('ROLLBACK');
      const res = await borrar(p, p.cuentaId, { confirmar: true });
      expect(res.status).toBe(200);
      expect(res.body.data.movimientos_borrados).toBe(2);
    } finally {
      await otra.end();
    }
  });

  // Carrera: otra conexión bloquea la cuenta, el borrado espera, y un
  // movimiento que intenta confirmarse durante el bloqueo también se rechaza.
  it('rechaza un movimiento que se confirma mientras el borrado espera el bloqueo', async () => {
    const p = await conHistorial();
    const otra = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await otra.connect();
    try {
      await otra.query('BEGIN');
      await otra.query('SELECT id FROM cuentas WHERE id = $1 FOR UPDATE', [
        p.cuentaId,
      ]);
      const peticion = borrar(p, p.cuentaId, { confirmar: true }).then(
        (r) => r,
      );
      for (let i = 0; ; i++) {
        const filas = await db.query(
          `SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (filas.length) break;
        if (i > 200) throw new Error('El borrado nunca esperó el bloqueo');
        await new Promise((r) => setTimeout(r, 25));
      }
      await expect(
        otra.query(
          `INSERT INTO movimientos
             (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
           VALUES ('Egreso', 1, '2026-12-01', 'compra', 100, $1, $2, $3)`,
          [p.egresoId, p.cuentaId, p.id],
        ),
      ).rejects.toThrow(/cuenta está archivada/);
      await otra.query('ROLLBACK');
      const res = await peticion;
      expect(res.status).toBe(200);
      expect(res.body.data.movimientos_borrados).toBe(2);
      expect(await contar(p.cuentaId)).toEqual({ cuentas: 0, movimientos: 0 });
    } finally {
      await otra.end();
    }
  });
});
