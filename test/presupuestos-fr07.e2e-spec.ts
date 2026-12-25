import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { crearApp, crearCuenta, crearPersona } from './support/app';

// FR-07 Presupuestos: API HTTP (e2e).
// CONTRATO CONFIRMADO por el owner (issue #42). Falta implementar (Larry):
//   POST   /presupuestos          { categoria_id? | null (global), mes: 'YYYY-MM-01',
//                                    importe_limite, umbral_aviso? } -> 201 { data: mensaje }
//   PUT    /presupuestos/:id      { importe_limite?, umbral_aviso? } -> 200 { data: mensaje }
//                                    (no cambia categoría ni mes; 404 si es ajeno)
//   DELETE /presupuestos/:id      -> 200 { data: mensaje } (borrado lógico; 404 si es ajeno)
//   GET    /presupuestos?mes=YYYY-MM-01 -> 200 { data: { presupuestos: [
//                                    { id, categoria: { id, nombre, descripcion } | null, mes, importeLimite,
//                                      umbralAviso, importeGastado,
//                                      importePendiente, importeRestante,
//                                      porcentajeUsado, estado } ] } }
//   POST   /presupuestos/copiar   { mes: 'YYYY-MM-01' } -> 201 { data: { creados } }
// Crear, editar y borrar devuelven el mensaje del servicio en data; copiar devuelve { creados } en data.
// Movimientos y transferencias usan las rutas ya existentes (FR-03, FR-05).

const MES = '2026-06-01';
const MES_ANTERIOR = '2026-05-01';
const MES_SIGUIENTE = '2026-07-01';
const FECHA = '2026-06-10';

describe('FR-07 Presupuestos (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const nuevaPersona = async () => {
    const p = await crearPersona(app, db);
    await db.query('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  const categoriaNueva = async (usuarioId: string, nombre: string) => {
    const [fila] = await db.query(
      `INSERT INTO categorias (nombre, tipo, color, icono, usuario_id)
       VALUES ($1, 'Egreso', '#000000', 'pi-tag', $2) RETURNING id`,
      [nombre, usuarioId],
    );
    return fila.id as string;
  };

  const categoriaSistema = async (
    usuarioId: string,
    clave: string,
    tipo: string,
  ) => {
    const [fila] = await db.query(
      `SELECT id FROM categorias WHERE usuario_id = $1 AND clave_sistema = $2 AND tipo = $3`,
      [usuarioId, clave, tipo],
    );
    return fila.id as string;
  };

  const gasto = (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    datos: {
      movimiento: number;
      estado?: number;
      categoria_id?: string;
      transferencia_tipo?: 'externa';
    },
  ) =>
    p.post('/movimientos', {
      tipo: 'Egreso',
      estado: datos.estado ?? 1,
      fecha: FECHA,
      concepto: 'Gasto FR-07',
      movimiento: datos.movimiento,
      categoria_id: datos.categoria_id ?? p.egresoId,
      cuenta_id: p.cuentaId,
      ...(datos.transferencia_tipo
        ? { transferencia_tipo: 'externa', contraparte: 'María Gómez' }
        : {}),
    });

  const crearPresupuesto = (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    cuerpo: Record<string, unknown>,
  ) =>
    p.post('/presupuestos', {
      mes: MES,
      importe_limite: 500,
      ...cuerpo,
    });

  const listar = async (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    mes = MES,
  ) => {
    const res = await p.get(`/presupuestos?mes=${mes}`);
    expect(res.status).toBe(200);
    return res.body.data.presupuestos as Array<Record<string, any>>;
  };

  const de = async (
    p: Awaited<ReturnType<typeof nuevaPersona>>,
    categoriaId: string | null,
  ) => {
    const fila = (await listar(p)).find(
      (x) => (x.categoria?.id ?? null) === categoriaId,
    );
    expect(fila).toBeDefined();
    return fila as Record<string, any>;
  };

  describe('AC-07.1 y AC-07.2: consumo y estado en la API', () => {
    it('presupuesto de 500 con 400 gastados: 80%, restante 100 y cerca_del_limite', async () => {
      const p = await nuevaPersona();
      expect(
        (await crearPresupuesto(p, { categoria_id: p.egresoId })).status,
      ).toBe(201);
      expect((await gasto(p, { movimiento: 400 })).status).toBe(201);

      const fila = await de(p, p.egresoId);
      expect(fila.umbralAviso).toBe(80);
      expect(Number(fila.importeGastado)).toBe(400);
      expect(Number(fila.porcentajeUsado)).toBe(80);
      expect(Number(fila.importeRestante)).toBe(100);
      expect(fila.estado).toBe('cerca_del_limite');
    });

    it('501 gastados de 500: excedido con restante negativo', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      await gasto(p, { movimiento: 501 });

      const fila = await de(p, p.egresoId);
      expect(Number(fila.porcentajeUsado)).toBe(100.2);
      expect(Number(fila.importeRestante)).toBe(-1);
      expect(fila.estado).toBe('excedido');
    });

    it('100% exacto (500 de 500): cerca_del_limite con restante 0, no excedido', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      await gasto(p, { movimiento: 500 });

      const fila = await de(p, p.egresoId);
      expect(Number(fila.porcentajeUsado)).toBe(100);
      expect(Number(fila.importeRestante)).toBe(0);
      expect(fila.estado).toBe('cerca_del_limite');
    });

    it('101% (505 de 500): excedido', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      await gasto(p, { movimiento: 505 });

      const fila = await de(p, p.egresoId);
      expect(Number(fila.porcentajeUsado)).toBe(101);
      expect(fila.estado).toBe('excedido');
    });
  });

  describe('AC-07.3: pendientes no consumen', () => {
    it('un gasto pendiente aparece aparte y no cambia el porcentaje', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      await gasto(p, { movimiento: 300, estado: 1 });
      await gasto(p, { movimiento: 200, estado: 0 });

      const fila = await de(p, p.egresoId);
      expect(Number(fila.importeGastado)).toBe(300);
      expect(Number(fila.importePendiente)).toBe(200);
      expect(Number(fila.porcentajeUsado)).toBe(60);
      expect(fila.estado).toBe('normal');
    });
  });

  describe('Transferencias (FR-05) y consumo', () => {
    it('externa con categoría sin presupuesto no suma; con presupuesto en su categoría sí', async () => {
      const p = await nuevaPersona();
      const ocio = await categoriaNueva(p.id, 'Ocio');
      await crearPresupuesto(p, { categoria_id: p.egresoId });

      await gasto(p, {
        movimiento: 150,
        categoria_id: ocio,
        transferencia_tipo: 'externa',
      });
      await gasto(p, { movimiento: 120, transferencia_tipo: 'externa' });

      const presupuestoSuper = await de(p, p.egresoId);
      expect(Number(presupuestoSuper.importeGastado)).toBe(120);
      expect((await listar(p)).some((x) => x.categoria?.id === ocio)).toBe(
        false,
      );
    });

    it('transferencia interna (POST /transferencias) no suma a ningún presupuesto', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {});
      const destino = await crearCuenta(db, p.id, 0);

      expect(
        (
          await p.post('/transferencias', {
            cuenta_origen_id: p.cuentaId,
            cuenta_destino_id: destino.id,
            importe: 250,
            fecha: FECHA,
            estado: 1,
          })
        ).status,
      ).toBe(201);

      expect(Number((await de(p, null)).importeGastado)).toBe(0);
    });

    it('categoría sin presupuesto no aparece en la lista (AC-07.5)', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      const sin = await categoriaNueva(p.id, 'Sin presupuesto');
      await gasto(p, { movimiento: 90, categoria_id: sin });

      expect((await listar(p)).some((x) => x.categoria?.id === sin)).toBe(
        false,
      );
    });
  });

  describe('Validación de creación', () => {
    it('crear con categoría de sistema Transferencia responde 400 (CM018)', async () => {
      const p = await nuevaPersona();
      const interna = await categoriaSistema(
        p.id,
        'transferencia_interna',
        'Egreso',
      );

      const res = await crearPresupuesto(p, { categoria_id: interna });
      expect(res.status).toBe(400);
    });

    it('crear con categoría archivada responde 409 (CM019)', async () => {
      const p = await nuevaPersona();
      const archivada = await categoriaNueva(p.id, 'Archivada');
      await db.query(
        'UPDATE categorias SET archivada_en = now() WHERE id = $1',
        [archivada],
      );

      const res = await crearPresupuesto(p, { categoria_id: archivada });
      expect(res.status).toBe(409);
    });

    it('crear con categoría borrada lógicamente responde 409 (CM019)', async () => {
      const p = await nuevaPersona();
      const borrada = await categoriaNueva(p.id, 'Borrada');
      await db.query('UPDATE categorias SET deleted_at = now() WHERE id = $1', [
        borrada,
      ]);

      const res = await crearPresupuesto(p, { categoria_id: borrada });
      expect(res.status).toBe(409);
    });

    it('importe 0 responde 400', async () => {
      const p = await nuevaPersona();
      const res = await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        importe_limite: 0,
      });
      expect(res.status).toBe(400);
    });

    it('umbral 101 responde 400', async () => {
      const p = await nuevaPersona();
      const res = await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        umbral_aviso: 101,
      });
      expect(res.status).toBe(400);
    });

    it('mes que no es día 1 responde 400', async () => {
      const p = await nuevaPersona();
      const res = await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        mes: '2026-06-15',
      });
      expect(res.status).toBe(400);
    });

    it('categoría de otro usuario responde 400 o 404 y no crea nada', async () => {
      const p = await nuevaPersona();
      const ajena = await nuevaPersona();
      const res = await crearPresupuesto(p, { categoria_id: ajena.egresoId });
      expect([400, 404]).toContain(res.status);
      expect(await listar(p)).toHaveLength(0);
    });

    it('sin token responde 401', async () => {
      const p = await nuevaPersona();
      const res = await request(app.getHttpServer()).get(
        `/presupuestos?mes=${MES}`,
      );
      expect(res.status).toBe(401);
    });
  });

  describe('Global, respuesta solo-mensaje y editar/borrar', () => {
    it('crear global con categoria_id omitido responde 201 con el mensaje en data', async () => {
      const p = await nuevaPersona();
      const res = await p.post('/presupuestos', {
        mes: MES,
        importe_limite: 1000,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toBe('Presupuesto creado con éxito');
      expect(Number((await de(p, null)).importeLimite)).toBe(1000);
    });

    it('crear global con categoria_id null responde 201', async () => {
      const p = await nuevaPersona();
      const res = await p.post('/presupuestos', {
        categoria_id: null,
        mes: MES,
        importe_limite: 1000,
      });
      expect(res.status).toBe(201);
      expect(Number((await de(p, null)).importeLimite)).toBe(1000);
    });

    it('PUT cambia importe_limite y umbral_aviso y responde con el mensaje en data', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        importe_limite: 500,
      });
      const id = (await de(p, p.egresoId)).id as string;

      const res = await p.put(`/presupuestos/${id}`, {
        importe_limite: 800,
        umbral_aviso: 90,
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toBe('Presupuesto actualizado con éxito');

      const fila = await de(p, p.egresoId);
      expect(Number(fila.importeLimite)).toBe(800);
      expect(fila.umbralAviso).toBe(90);
    });

    it('PUT con importe_limite 0 responde 400 y no cambia nada', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        importe_limite: 500,
      });
      const id = (await de(p, p.egresoId)).id as string;

      expect(
        (await p.put(`/presupuestos/${id}`, { importe_limite: 0 })).status,
      ).toBe(400);
      expect(Number((await de(p, p.egresoId)).importeLimite)).toBe(500);
    });

    it('PUT no cambia la categoría ni el mes: responde 400 y la fila queda igual', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        importe_limite: 500,
      });
      const otra = await categoriaNueva(p.id, 'Otra');
      const id = (await de(p, p.egresoId)).id as string;

      expect(
        (await p.put(`/presupuestos/${id}`, { categoria_id: otra })).status,
      ).toBe(400);
      expect(
        (await p.put(`/presupuestos/${id}`, { mes: MES_SIGUIENTE })).status,
      ).toBe(400);
      expect((await de(p, p.egresoId)).id).toBe(id);
      expect(await listar(p, MES_SIGUIENTE)).toHaveLength(0);
    });

    it('PUT de presupuesto ajeno responde 404 y no cambia nada', async () => {
      const p = await nuevaPersona();
      const ajena = await nuevaPersona();
      await crearPresupuesto(ajena, {
        categoria_id: ajena.egresoId,
        importe_limite: 500,
      });
      const id = (await de(ajena, ajena.egresoId)).id as string;

      expect(
        (await p.put(`/presupuestos/${id}`, { importe_limite: 1 })).status,
      ).toBe(404);
      expect(Number((await de(ajena, ajena.egresoId)).importeLimite)).toBe(500);
    });

    it('DELETE es borrado lógico: responde con el mensaje en data, sale de la lista y la fila queda con deleted_at', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      const id = (await de(p, p.egresoId)).id as string;

      const res = await p.delete(`/presupuestos/${id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toBe('Presupuesto eliminado con éxito');

      expect((await listar(p)).some((x) => x.id === id)).toBe(false);
      const [fila] = await db.query(
        'SELECT deleted_at FROM presupuestos WHERE id = $1',
        [id],
      );
      expect(fila.deleted_at).not.toBeNull();
    });

    it('tras borrar, se puede crear otro presupuesto para la misma categoría y mes', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, { categoria_id: p.egresoId });
      const id = (await de(p, p.egresoId)).id as string;
      await p.delete(`/presupuestos/${id}`);

      const res = await crearPresupuesto(p, {
        categoria_id: p.egresoId,
        importe_limite: 300,
      });
      expect(res.status).toBe(201);
      expect(Number((await de(p, p.egresoId)).importeLimite)).toBe(300);
    });

    it('DELETE de presupuesto ajeno responde 404 y no borra', async () => {
      const p = await nuevaPersona();
      const ajena = await nuevaPersona();
      await crearPresupuesto(ajena, { categoria_id: ajena.egresoId });
      const id = (await de(ajena, ajena.egresoId)).id as string;

      expect((await p.delete(`/presupuestos/${id}`)).status).toBe(404);
      const [fila] = await db.query(
        'SELECT deleted_at FROM presupuestos WHERE id = $1',
        [id],
      );
      expect(fila.deleted_at).toBeNull();
    });
  });

  describe('AC-07.4: copiar el mes anterior', () => {
    it('copia límites, categorías y umbral; segunda copia responde 0 y no duplica', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {
        mes: MES_ANTERIOR,
        importe_limite: 1000,
        umbral_aviso: 90,
      });
      await crearPresupuesto(p, {
        mes: MES_ANTERIOR,
        categoria_id: p.egresoId,
        importe_limite: 500,
        umbral_aviso: 90,
      });

      const primera = await p.post('/presupuestos/copiar', { mes: MES });
      expect(primera.status).toBe(201);
      expect(primera.body.data.creados).toBe(2);

      const copiada = await de(p, p.egresoId);
      expect(Number(copiada.importeLimite)).toBe(500);
      expect(copiada.umbralAviso).toBe(90);

      const segunda = await p.post('/presupuestos/copiar', { mes: MES });
      expect(segunda.body.data.creados).toBe(0);
      expect(await listar(p)).toHaveLength(2);
    });

    it('no pisa un presupuesto que ya existe en el mes destino', async () => {
      const p = await nuevaPersona();
      await crearPresupuesto(p, {
        mes: MES_ANTERIOR,
        categoria_id: p.egresoId,
        importe_limite: 500,
      });
      await crearPresupuesto(p, {
        mes: MES,
        categoria_id: p.egresoId,
        importe_limite: 800,
      });

      await p.post('/presupuestos/copiar', { mes: MES });

      expect(Number((await de(p, p.egresoId)).importeLimite)).toBe(800);
    });

    it('sin mes anterior responde 201 con 0 creados', async () => {
      const p = await nuevaPersona();
      const res = await p.post('/presupuestos/copiar', { mes: MES_SIGUIENTE });
      expect(res.status).toBe(201);
      expect(res.body.data.creados).toBe(0);
    });
  });

  // Pendiente de decisión del owner (riesgo de doble conteo). Solo documenta el caso.
  it.todo(
    'PENDIENTE DE DECISIÓN: gasto manual "asado" en Comida (10.000) y transferencia externa por el mismo pago en Comida: hoy ambos cuentan y el presupuesto se duplica',
  );
});
