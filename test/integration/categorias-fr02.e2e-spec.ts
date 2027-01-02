import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { MailService } from '@/core/services/mail.service';
import { CategoriaErrorMensaje } from '@/api/categorias/messages/categoria.message';
import { crearApp, crearPersona, saldoDe, sql } from '../support/app';
import { cifrar } from '../support/cifrado';

const POR_DEFECTO = {
  Ingreso: ['Otros ingresos', 'Sueldo'],
  Egreso: [
    'Alquiler',
    'Educación',
    'Ocio',
    'Otros gastos',
    'Salud',
    'Servicios',
    'Supermercado',
    'Transporte',
  ],
};

describe('FR-02 Categorías', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const crear = async (p: Persona, datos: object = {}) => {
    const nombre = `Cat ${randomUUID().slice(0, 8)}`;
    await p
      .post('/categorias', { nombre, tipo: 'Egreso', ...datos })
      .expect(201);
    const [{ id }] = await db.query(
      'SELECT id FROM categorias WHERE usuario_id = $1 AND nombre = $2',
      [p.id, (datos as { nombre?: string }).nombre ?? nombre],
    );
    return id as string;
  };

  const movimiento = (p: Persona, categoriaId = p.egresoId) => ({
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto: 'compra',
    movimiento: 100,
    categoria_id: categoriaId,
    cuenta_id: p.cuentaId,
  });

  const fila = async (id: string) =>
    (
      await db.query(
        'SELECT padre_id, archivada_en, deleted_at, tipo FROM categorias WHERE id = $1',
        [id],
      )
    )[0];

  const ids = async (p: Persona, consulta = '') => {
    const res = await p.get(`/categorias?limit=50${consulta}`).expect(200);
    return res.body.data.categorias.map((c: { id: string }) => c.id);
  };

  it('la 006 es idempotente', async () => {
    await db.query(sql('006_categorias_fr02.sql'));
  });

  it('AC-02.1: un usuario registrado tiene las 14 categorías por defecto (10 comunes + 4 de sistema)', async () => {
    jest
      .spyOn(MailService.prototype, 'sendMail')
      .mockResolvedValue({ ok: true } as never);
    const email = `${randomUUID()}@test.local`;
    await request(app.getHttpServer())
      .post('/auth/registrarse')
      .set(
        'X-Client-Data',
        cifrar({
          nombre: 'Ana',
          apellido: 'Prueba',
          email,
          password: 'Clave-segura-1',
          confirm_password: 'Clave-segura-1',
        }),
      )
      .expect(201);
    // La cuenta por defecto se crea después de responder.
    for (let i = 0; i < 100; i++) {
      const [{ n }] = await db.query(
        `SELECT count(*)::int AS n FROM cuentas c
           JOIN usuarios u ON u.id = c.usuario_id WHERE u.email = $1`,
        [email],
      );
      if (n) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const filas = await db.query(
      `SELECT c.tipo, c.nombre FROM categorias c
         JOIN usuarios u ON u.id = c.usuario_id
        WHERE u.email = $1 ORDER BY c.nombre`,
      [email],
    );
    for (const [tipo, nombres] of Object.entries(POR_DEFECTO)) {
      expect(filas.filter((f) => f.tipo === tipo).map((f) => f.nombre)).toEqual(
        nombres,
      );
    }
  });

  it('FR-15.5: "Nota de crédito" se puede elegir en un movimiento manual', async () => {
    const p = await crearPersona(app, db);
    await db.query('SELECT crear_categorias_sistema($1)', [p.id]);
    const [cat] = await db.query(
      `SELECT id FROM categorias
        WHERE usuario_id = $1 AND clave_sistema = 'nota_credito'`,
      [p.id],
    );
    await db.query(
      `INSERT INTO movimientos (usuario_id, cuenta_id, categoria_id, tipo, importe, fecha, concepto)
       VALUES ($1, $2, $3, 'Ingreso', 10, CURRENT_DATE, 'Devolución')`,
      [p.id, p.cuentaId, cat.id],
    );
  });

  it('AC-02.2: duplicado del mismo tipo da 409, en el otro tipo se permite', async () => {
    const p = await crearPersona(app, db);
    await crear(p, { nombre: 'Mercado' });
    const res = await p
      .post('/categorias', { nombre: 'mercado', tipo: 'Egreso' })
      .expect(409);
    expect(res.body.message.message).toBe(
      CategoriaErrorMensaje.CATEGORY_NOMBRE_EXIST,
    );
    await p
      .post('/categorias', { nombre: 'Mercado', tipo: 'Ingreso' })
      .expect(201);
  });

  it('AC-02.2: dos altas simultáneas dejan una sola y la otra da 409', async () => {
    const p = await crearPersona(app, db);
    const alta = () =>
      p.post('/categorias', { nombre: 'Doble', tipo: 'Egreso' }).then((r) => r);
    const res = await Promise.all([alta(), alta(), alta()]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it('AC-02.3: no cambia el tipo si tiene movimientos (400)', async () => {
    const p = await crearPersona(app, db);
    await p.post('/movimientos', movimiento(p)).expect(201);
    const res = await p
      .put(`/categorias/${p.egresoId}`, { tipo: 'Ingreso' })
      .expect(400);
    expect(res.body.message.message).toBe(
      'No se puede cambiar el tipo de una categoría con movimientos',
    );
    expect((await fila(p.egresoId)).tipo).toBe('Egreso');
  });

  describe('categoría padre', () => {
    it('se asigna, se devuelve y se quita con null', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      const res = await p.get(`/categorias/${hija}`).expect(200);
      expect(res.body.data.padreId).toBe(padre);
      expect(res.body.data.archivadaEn).toBeNull();
      await p.put(`/categorias/${hija}`, { padreId: null }).expect(200);
      expect((await fila(hija)).padre_id).toBeNull();
      await p.put(`/categorias/${hija}`, { padreId: padre }).expect(200);
      expect((await fila(hija)).padre_id).toBe(padre);
    });

    it('jerarquía inválida da 400: otro tipo, otro usuario, dos niveles, sí misma', async () => {
      const p = await crearPersona(app, db);
      const ajeno = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      for (const padreId of [p.ingresoId, ajeno.egresoId, hija, randomUUID()]) {
        await p
          .post('/categorias', { nombre: 'Nueva', tipo: 'Egreso', padreId })
          .expect(400);
      }
      await p.put(`/categorias/${padre}`, { padreId: padre }).expect(400);
    });

    it('cambiar el tipo de un padre o de una hija da 400, no 500', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.put(`/categorias/${padre}`, { tipo: 'Ingreso' }).expect(400);
      await p.put(`/categorias/${hija}`, { tipo: 'Ingreso' }).expect(400);
    });

    it('no se elimina un padre con subcategorías (409)', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      await crear(p, { padreId: padre });
      const res = await p.delete(`/categorias/${padre}`).expect(409);
      expect(res.body.message.message).toBe(
        CategoriaErrorMensaje.CATEGORY_HAS_CHILDREN,
      );
    });
  });

  describe('archivar', () => {
    it('sale de los selectores, se ve en archivadas y vuelve al desarchivar', async () => {
      const p = await crearPersona(app, db);
      await ids(p); // deja caché
      await p.post(`/categorias/${p.egresoId}/archivar`).expect(200);
      expect(await ids(p)).not.toContain(p.egresoId);
      expect(await ids(p, '&estado=archivadas')).toEqual([p.egresoId]);
      expect(await ids(p, '&estado=todas')).toContain(p.egresoId);
      await p.post(`/categorias/${p.egresoId}/desarchivar`).expect(200);
      expect(await ids(p)).toContain(p.egresoId);
    });

    it('archivar un padre archiva también sus hijas', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.post(`/categorias/${padre}/archivar`).expect(200);
      expect((await fila(hija)).archivada_en).not.toBeNull();
      expect((await fila(p.egresoId)).archivada_en).toBeNull();
    });

    it('desarchivar un padre no reactiva las hijas: cada una a mano', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const una = await crear(p, { padreId: padre });
      const otra = await crear(p, { padreId: padre });
      await p.post(`/categorias/${padre}/archivar`).expect(200);
      await p.post(`/categorias/${padre}/desarchivar`).expect(200);
      expect((await fila(padre)).archivada_en).toBeNull();
      expect((await fila(una)).archivada_en).not.toBeNull();
      expect((await fila(otra)).archivada_en).not.toBeNull();
      await p.post(`/categorias/${una}/desarchivar`).expect(200);
      expect((await fila(una)).archivada_en).toBeNull();
      expect((await fila(otra)).archivada_en).not.toBeNull();
    });

    it('no se desarchiva una hija con el padre archivado (409)', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.post(`/categorias/${padre}/archivar`).expect(200);
      const res = await p.post(`/categorias/${hija}/desarchivar`).expect(409);
      expect(res.body.message.message).toBe(
        CategoriaErrorMensaje.CATEGORY_PARENT_ARCHIVED,
      );
      expect((await fila(hija)).archivada_en).not.toBeNull();
    });

    it('archivar una hija no toca al padre', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.post(`/categorias/${hija}/archivar`).expect(200);
      expect((await fila(padre)).archivada_en).toBeNull();
    });

    it('no admite movimientos nuevos (409) pero deja editar los que ya tenía', async () => {
      const p = await crearPersona(app, db);
      await p.post('/movimientos', movimiento(p)).expect(201);
      const [{ id }] = await db.query(
        'SELECT id FROM movimientos WHERE usuario_id = $1',
        [p.id],
      );
      const otra = await crear(p);
      await p.post(`/categorias/${p.egresoId}/archivar`).expect(200);

      await p.post('/movimientos', movimiento(p)).expect(409);
      await p
        .put(`/movimientos/${id}`, { ...movimiento(p), concepto: 'otra' })
        .expect(200);
      await p.put(`/movimientos/${id}`, movimiento(p, otra)).expect(200);
      await p.put(`/movimientos/${id}`, movimiento(p)).expect(409);
    });

    it('el nombre de una archivada sigue ocupado (409)', async () => {
      const p = await crearPersona(app, db);
      const id = await crear(p, { nombre: 'Viajes' });
      await p.post(`/categorias/${id}/archivar`).expect(200);
      await p
        .post('/categorias', { nombre: 'Viajes', tipo: 'Egreso' })
        .expect(409);
    });

    it('la de otro usuario responde 404', async () => {
      const p = await crearPersona(app, db);
      const ajeno = await crearPersona(app, db);
      await ajeno.post(`/categorias/${p.egresoId}/archivar`).expect(404);
      await ajeno.post(`/categorias/${p.egresoId}/desarchivar`).expect(404);
    });
  });

  describe('AC-02.4: eliminar con movimientos', () => {
    const conMovimientos = async () => {
      const p = await crearPersona(app, db, 1000);
      await p.post('/movimientos', movimiento(p)).expect(201);
      await p.post('/movimientos', movimiento(p)).expect(201);
      const [{ id }] = await db.query(
        'SELECT id FROM movimientos WHERE usuario_id = $1 LIMIT 1',
        [p.id],
      );
      await p.delete(`/movimientos/${id}`).expect(200);
      return p;
    };
    const enCategoria = async (id: string) =>
      (
        await db.query(
          'SELECT count(*)::int AS n FROM movimientos WHERE categoria_id = $1',
          [id],
        )
      )[0].n;

    it('eliminar directo da 409 y pide reasignar o archivar', async () => {
      const p = await conMovimientos();
      const res = await p.delete(`/categorias/${p.egresoId}`).expect(409);
      expect(res.body.message.message).toBe(
        CategoriaErrorMensaje.CATEGORY_HAS_MOVEMENTS,
      );
      expect((await fila(p.egresoId)).deleted_at).toBeNull();
    });

    it('reasigna todos (también los borrados), elimina y no toca el saldo', async () => {
      const p = await conMovimientos();
      const destino = await crear(p);
      const saldo = await saldoDe(db, p.cuentaId);
      const res = await p
        .post(`/categorias/${p.egresoId}/reasignar`, { destinoId: destino })
        .expect(200);
      expect(res.body.data.movimientos_reasignados).toBe(2);
      expect(await enCategoria(destino)).toBe(2);
      expect(await enCategoria(p.egresoId)).toBe(0);
      expect((await fila(p.egresoId)).deleted_at).not.toBeNull();
      expect(await saldoDe(db, p.cuentaId)).toBe(saldo);
    });

    it('rechaza destino de otro tipo, archivado o el mismo (400) y ajeno (404)', async () => {
      const p = await conMovimientos();
      const ajeno = await crearPersona(app, db);
      const archivada = await crear(p);
      await p.post(`/categorias/${archivada}/archivar`).expect(200);
      const reasignar = (destinoId?: string) =>
        p.post(`/categorias/${p.egresoId}/reasignar`, { destinoId });
      await reasignar(p.ingresoId).expect(400);
      await reasignar(archivada).expect(400);
      await reasignar(p.egresoId).expect(400);
      await reasignar(undefined).expect(400);
      await reasignar(ajeno.egresoId).expect(404);
      await ajeno
        .post(`/categorias/${p.egresoId}/reasignar`, {
          destinoId: ajeno.egresoId,
        })
        .expect(404);
      expect(await enCategoria(p.egresoId)).toBe(2);
    });
  });

  describe('carreras (dos conexiones)', () => {
    let otra: Client;
    beforeAll(async () => {
      otra = new Client({
        host: process.env.DATABASE_HOST,
        port: Number(process.env.DATABASE_PORT) || 5432,
        user: process.env.DATABASE_USER,
        password: process.env.DATABASE_PASSWORD,
        database: process.env.DATABASE_BASEDATOS,
      });
      await otra.connect();
    });
    afterEach(() => otra.query('ROLLBACK'));
    afterAll(() => otra.end());

    const hastaQueEspere = async () => {
      const [{ pid }] = (await otra.query('SELECT pg_backend_pid() AS pid'))
        .rows;
      for (let i = 0; i < 400; i++) {
        const filas = await db.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
          [pid],
        );
        if (filas.length) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('La petición nunca esperó el bloqueo');
    };

    it('eliminar mientras se carga un movimiento da 409 (CM004)', async () => {
      const p = await crearPersona(app, db);
      await otra.query('BEGIN');
      await otra.query(
        `INSERT INTO movimientos
           (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id, usuario_id)
         VALUES ('Egreso', 1, '2026-12-01', 'compra', 100, $1, $2, $3)`,
        [p.egresoId, p.cuentaId, p.id],
      );
      const borrado = p.delete(`/categorias/${p.egresoId}`).then((r) => r);
      await hastaQueEspere();
      await otra.query('COMMIT');
      expect((await borrado).status).toBe(409);
      expect((await fila(p.egresoId)).deleted_at).toBeNull();
    });

    it('cargar un movimiento mientras se archiva la categoría da 409 (CM006)', async () => {
      const p = await crearPersona(app, db);
      await otra.query('BEGIN');
      await otra.query(
        'UPDATE categorias SET archivada_en = now() WHERE id = $1',
        [p.egresoId],
      );
      const alta = p.post('/movimientos', movimiento(p)).then((r) => r);
      await hastaQueEspere();
      await otra.query('COMMIT');
      expect((await alta).status).toBe(409);
    });

    it('desarchivar una hija mientras se archiva el padre da 409', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.post(`/categorias/${hija}/archivar`).expect(200);
      await otra.query('BEGIN');
      await otra.query(
        'UPDATE categorias SET archivada_en = now() WHERE id = $1',
        [padre],
      );
      const alta = p.post(`/categorias/${hija}/desarchivar`).then((r) => r);
      await hastaQueEspere();
      await otra.query('COMMIT');
      expect((await alta).status).toBe(409);
      expect((await fila(hija)).archivada_en).not.toBeNull();
    });

    it('archivar el padre espera un desarchivado en curso y lo incluye', async () => {
      const p = await crearPersona(app, db);
      const padre = await crear(p);
      const hija = await crear(p, { padreId: padre });
      await p.post(`/categorias/${hija}/archivar`).expect(200);
      await otra.query('BEGIN');
      await otra.query(
        'SELECT 1 FROM categorias WHERE id = $1 FOR NO KEY UPDATE',
        [padre],
      );
      await otra.query(
        'UPDATE categorias SET archivada_en = NULL WHERE id = $1',
        [hija],
      );
      const baja = p.post(`/categorias/${padre}/archivar`).then((r) => r);
      await hastaQueEspere();
      await otra.query('COMMIT');
      expect((await baja).status).toBe(200);
      expect((await fila(hija)).archivada_en).not.toBeNull();
    });
  });
});
