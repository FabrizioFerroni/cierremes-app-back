import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Client } from 'pg';
import { crearApp, crearPersona, crearCuenta } from '../support/app';

// FR-07 Presupuestos: reglas del modelo en la base (migración 013).
// Tabla presupuestos, trigger de categoría, vista vw_presupuestos_progreso y
// función copiar_presupuestos_mes. Corre contra la base temporal cierremes_test.

const MES = '2026-06-01';
const MES_ANTERIOR = '2026-05-01';
const MES_SIGUIENTE = '2026-07-01';
const CONTRAPARTE = 'María Gómez';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

describe('FR-07 Presupuestos: modelo en base (integración)', () => {
  let app: INestApplication;
  let db: DataSource;
  // Cliente pg directo: DataSource del proyecto no conserva el SQLSTATE (23505, CM018...).
  let pg: Client;
  const q = async (texto: string, params: unknown[] = []) =>
    (await pg.query(texto, params)).rows;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
    pg = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await pg.connect();
  });
  afterAll(async () => {
    await pg.end();
    await app.close();
  });

  const nuevaPersona = async () => {
    const p = await crearPersona(app, db);
    await q('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  const categoriaSistema = async (
    usuarioId: string,
    clave: string,
    tipo: 'Egreso' | 'Ingreso' = 'Egreso',
  ) => {
    const [fila] = await q(
      `SELECT id FROM categorias
        WHERE usuario_id = $1 AND clave_sistema = $2 AND tipo = $3
          AND deleted_at IS NULL`,
      [usuarioId, clave, tipo],
    );
    return fila.id as string;
  };

  const categoriaNueva = async (usuarioId: string, nombre: string) => {
    const [fila] = await q(
      `INSERT INTO categorias (nombre, tipo, color, icono, usuario_id)
       VALUES ($1, 'Egreso', '#000000', 'pi-tag', $2) RETURNING id`,
      [nombre, usuarioId],
    );
    return fila.id as string;
  };

  const presupuesto = async (
    usuarioId: string,
    datos: {
      categoriaId?: string | null;
      mes?: string;
      limite?: number;
      umbral?: number;
    } = {},
  ) => {
    const [fila] = await q(
      `INSERT INTO presupuestos
         (usuario_id, categoria_id, mes, importe_limite, umbral_aviso)
       VALUES ($1, $2, $3, $4, COALESCE($5, 80.00)) RETURNING id`,
      [
        usuarioId,
        datos.categoriaId ?? null,
        datos.mes ?? MES,
        datos.limite ?? 500,
        datos.umbral ?? null,
      ],
    );
    return fila.id as string;
  };

  const movimiento = async (
    p: Persona,
    datos: {
      importe: number;
      fecha?: string;
      estado?: 0 | 1;
      tipo?: 'Egreso' | 'Ingreso';
      categoriaId?: string;
      transferencia?: 'externa';
      borrado?: boolean;
    },
  ) => {
    await q(
      `INSERT INTO movimientos
         (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
          estado, transferencia_tipo, contraparte, deleted_at)
       VALUES ($1, $2, $3, $4, 'Fixture FR-07', $5, $6, $7, $8, $9,
               CASE WHEN $10 THEN now() END)`,
      [
        p.id,
        p.cuentaId,
        datos.categoriaId ?? p.egresoId,
        datos.tipo ?? 'Egreso',
        datos.importe,
        datos.fecha ?? '2026-06-10',
        datos.estado ?? 1,
        datos.transferencia ?? null,
        datos.transferencia === 'externa' ? CONTRAPARTE : null,
        datos.borrado ?? false,
      ],
    );
  };

  const progreso = async (id: string) => {
    const [fila] = await q(
      'SELECT * FROM vw_presupuestos_progreso WHERE id = $1',
      [id],
    );
    return fila as Record<string, string | null> | undefined;
  };

  // Código de error de Postgres (SQLSTATE o código propio CMxxx) del error de TypeORM.
  const codigoDe = async (promesa: Promise<unknown>) => {
    try {
      await promesa;
    } catch (error) {
      return (error as { code?: string }).code;
    }
    return 'sin error';
  };

  describe('AC-07.1 y AC-07.2: consumo y estado', () => {
    it('400 gastados de 500 dan 80.00%, restante 100.00 y cerca_del_limite', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      await movimiento(p, { importe: 400 });

      const fila = await progreso(id);
      expect(Number(fila.importe_gastado)).toBe(400);
      expect(Number(fila.porcentaje_usado)).toBe(80);
      expect(Number(fila.importe_restante)).toBe(100);
      expect(fila.estado).toBe('cerca_del_limite');
    });

    it('501 gastados de 500 dan 100.20%, restante -1.00 y excedido', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      await movimiento(p, { importe: 501 });

      const fila = await progreso(id);
      expect(Number(fila.porcentaje_usado)).toBe(100.2);
      expect(Number(fila.importe_restante)).toBe(-1);
      expect(fila.estado).toBe('excedido');
    });

    it('100% exacto (500 de 500) queda cerca_del_limite con restante 0 y no excedido', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      await movimiento(p, { importe: 500 });

      const fila = await progreso(id);
      expect(Number(fila.porcentaje_usado)).toBe(100);
      expect(Number(fila.importe_restante)).toBe(0);
      expect(fila.estado).toBe('cerca_del_limite');
    });

    it('101% (505 de 500) es excedido con restante -5.00', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      await movimiento(p, { importe: 505 });

      const fila = await progreso(id);
      expect(Number(fila.porcentaje_usado)).toBe(101);
      expect(Number(fila.importe_restante)).toBe(-5);
      expect(fila.estado).toBe('excedido');
    });

    it('usa el umbral configurado y, si no se indica, 80', async () => {
      const p = await nuevaPersona();
      const porDefecto = await presupuesto(p.id, { categoriaId: p.egresoId });
      const personalizado = await presupuesto(p.id, {
        categoriaId: await categoriaNueva(p.id, 'Ocio'),
        umbral: 50,
      });
      await movimiento(p, { importe: 300 });

      expect(Number((await progreso(porDefecto)).umbral_aviso)).toBe(80);
      expect((await progreso(porDefecto)).estado).toBe('normal');
      expect(Number((await progreso(personalizado)).umbral_aviso)).toBe(50);
      expect((await progreso(personalizado)).estado).toBe('normal');
    });
  });

  describe('AC-07.3: pendientes no consumen', () => {
    it('un gasto pendiente va a importe_pendiente y no cambia el porcentaje', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      await movimiento(p, { importe: 300, estado: 1 });
      const antes = await progreso(id);

      await movimiento(p, { importe: 200, estado: 0 });
      const despues = await progreso(id);

      expect(Number(despues.importe_pendiente)).toBe(200);
      expect(Number(despues.importe_gastado)).toBe(
        Number(antes.importe_gastado),
      );
      expect(Number(despues.porcentaje_usado)).toBe(60);
      expect(Number(despues.importe_restante)).toBe(200);
      expect(despues.estado).toBe('normal');
    });
  });

  describe('Alcance del consumo', () => {
    it('solo cuentan egresos de esa categoría, del mes, no borrados y no ingresos', async () => {
      const p = await nuevaPersona();
      const id = await presupuesto(p.id, { categoriaId: p.egresoId });
      const otra = await categoriaNueva(p.id, 'Ocio');
      await movimiento(p, { importe: 100 });
      await movimiento(p, { importe: 1000, categoriaId: otra });
      await movimiento(p, { importe: 1000, fecha: '2026-05-31' });
      await movimiento(p, { importe: 1000, fecha: '2026-07-01' });
      await movimiento(p, { importe: 1000, borrado: true });
      await movimiento(p, {
        importe: 1000,
        tipo: 'Ingreso',
        categoriaId: p.ingresoId,
      });

      expect(Number((await progreso(id)).importe_gastado)).toBe(100);
    });

    it('el global suma las categorías de egreso del mes', async () => {
      const p = await nuevaPersona();
      const global = await presupuesto(p.id, { limite: 1000 });
      const otra = await categoriaNueva(p.id, 'Ocio');
      await movimiento(p, { importe: 300 });
      await movimiento(p, { importe: 200, categoriaId: otra });

      expect(Number((await progreso(global)).importe_gastado)).toBe(500);
    });
  });

  describe('Transferencias (FR-05)', () => {
    it('una transferencia interna no suma a ningún presupuesto', async () => {
      const p = await nuevaPersona();
      const global = await presupuesto(p.id, { limite: 1000 });
      const interna = await categoriaSistema(p.id, 'transferencia_interna');
      const internaIngreso = await categoriaSistema(
        p.id,
        'transferencia_interna',
        'Ingreso',
      );
      const destino = await crearCuenta(db, p.id, 0);
      const grupo = '6f1d2c3a-0000-4000-8000-00000000f707';
      // Las dos patas en una misma transacción (el trigger exige ambas).
      await pg.query('BEGIN');
      await pg.query(
        `INSERT INTO movimientos
           (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
            estado, transferencia_tipo, transferencia_id)
         VALUES ($1, $2, $3, 'Egreso', 'Interna FR-07', 250, '2026-06-10', 1,
                 'interna', $4)`,
        [p.id, p.cuentaId, interna, grupo],
      );
      await pg.query(
        `INSERT INTO movimientos
           (usuario_id, cuenta_id, categoria_id, tipo, concepto, importe, fecha,
            estado, transferencia_tipo, transferencia_id)
         VALUES ($1, $2, $3, 'Ingreso', 'Interna FR-07', 250, '2026-06-10', 1,
                 'interna', $4)`,
        [p.id, destino.id, internaIngreso, grupo],
      );
      await pg.query('COMMIT');

      const fila = await progreso(global);
      expect(Number(fila.importe_gastado)).toBe(0);
    });

    it('externa sin presupuesto en su categoría no suma ni en la categoría ni en el global', async () => {
      const p = await nuevaPersona();
      const global = await presupuesto(p.id, { limite: 1000 });
      const sinPresupuesto = await categoriaNueva(p.id, 'Ocio');
      await movimiento(p, {
        importe: 200,
        categoriaId: sinPresupuesto,
        transferencia: 'externa',
      });

      expect(Number((await progreso(global)).importe_gastado)).toBe(0);
    });

    it('externa con presupuesto en su categoría suma en esa categoría y en el global', async () => {
      const p = await nuevaPersona();
      const categoria = await presupuesto(p.id, { categoriaId: p.egresoId });
      const global = await presupuesto(p.id, { limite: 1000 });
      await movimiento(p, { importe: 200, transferencia: 'externa' });

      expect(Number((await progreso(categoria)).importe_gastado)).toBe(200);
      expect(Number((await progreso(global)).importe_gastado)).toBe(200);
    });
  });

  describe('AC-07.5: sin presupuesto no hay fila', () => {
    it('una categoría sin presupuesto no aparece en la vista', async () => {
      const p = await nuevaPersona();
      const sin = await categoriaNueva(p.id, 'Sin presupuesto');
      await movimiento(p, { importe: 100, categoriaId: sin });

      const [fila] = await q(
        'SELECT id FROM vw_presupuestos_progreso WHERE usuario_id = $1 AND categoria_id = $2',
        [p.id, sin],
      );
      expect(fila).toBeUndefined();
    });
  });

  describe('Validación de categoría (trigger)', () => {
    it('la categoría de sistema Transferencia no admite presupuesto (CM018)', async () => {
      const p = await nuevaPersona();
      const interna = await categoriaSistema(p.id, 'transferencia_interna');

      expect(await codigoDe(presupuesto(p.id, { categoriaId: interna }))).toBe(
        'CM018',
      );
    });

    it('una categoría archivada no admite presupuesto nuevo (CM019)', async () => {
      const p = await nuevaPersona();
      const archivada = await categoriaNueva(p.id, 'Archivada');
      await q('UPDATE categorias SET archivada_en = now() WHERE id = $1', [
        archivada,
      ]);

      expect(
        await codigoDe(presupuesto(p.id, { categoriaId: archivada })),
      ).toBe('CM019');
    });

    it('una categoría borrada lógicamente no admite presupuesto nuevo (CM019)', async () => {
      const p = await nuevaPersona();
      const borrada = await categoriaNueva(p.id, 'Borrada');
      await q('UPDATE categorias SET deleted_at = now() WHERE id = $1', [
        borrada,
      ]);

      expect(await codigoDe(presupuesto(p.id, { categoriaId: borrada }))).toBe(
        'CM019',
      );
    });

    it('un presupuesto creado antes de archivar la categoría sigue visible y editable', async () => {
      const p = await nuevaPersona();
      const categoria = await categoriaNueva(p.id, 'Luego archivada');
      const id = await presupuesto(p.id, { categoriaId: categoria });
      await q('UPDATE categorias SET archivada_en = now() WHERE id = $1', [
        categoria,
      ]);

      expect(await progreso(id)).toBeDefined();
      await q('UPDATE presupuestos SET importe_limite = 700 WHERE id = $1', [
        id,
      ]);
      expect(Number((await progreso(id)).importe_limite)).toBe(700);
    });
  });

  describe('Unicidad y restricciones', () => {
    it('no permite dos presupuestos activos de la misma categoría y mes (23505)', async () => {
      const p = await nuevaPersona();
      await presupuesto(p.id, { categoriaId: p.egresoId });

      expect(
        await codigoDe(presupuesto(p.id, { categoriaId: p.egresoId })),
      ).toBe('23505');
    });

    it('no permite dos globales activos del mismo mes (23505)', async () => {
      const p = await nuevaPersona();
      await presupuesto(p.id, { categoriaId: null });

      expect(await codigoDe(presupuesto(p.id, { categoriaId: null }))).toBe(
        '23505',
      );
    });

    it('rechaza mes que no es día 1, importe 0 y umbral fuera de 1..100 (23514)', async () => {
      const p = await nuevaPersona();

      expect(await codigoDe(presupuesto(p.id, { mes: '2026-06-15' }))).toBe(
        '23514',
      );
      expect(await codigoDe(presupuesto(p.id, { limite: 0 }))).toBe('23514');
      expect(await codigoDe(presupuesto(p.id, { umbral: 0 }))).toBe('23514');
      expect(await codigoDe(presupuesto(p.id, { umbral: 101 }))).toBe('23514');
    });

    it('la categoría de otro usuario se rechaza (23503)', async () => {
      const p = await nuevaPersona();
      const ajena = await nuevaPersona();

      expect(
        await codigoDe(presupuesto(p.id, { categoriaId: ajena.egresoId })),
      ).toBe('23503');
    });
  });

  describe('AC-07.4: copiar el mes anterior', () => {
    it('replica límites, categorías y umbral configurado en el mes destino', async () => {
      const p = await nuevaPersona();
      const otra = await categoriaNueva(p.id, 'Ocio');
      await presupuesto(p.id, { limite: 1000, mes: MES_ANTERIOR, umbral: 90 });
      await presupuesto(p.id, {
        categoriaId: p.egresoId,
        mes: MES_ANTERIOR,
        limite: 500,
        umbral: 90,
      });
      await presupuesto(p.id, {
        categoriaId: otra,
        mes: MES_ANTERIOR,
        limite: 300,
      });

      const [{ copiar_presupuestos_mes: creados }] = await q(
        'SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)',
        [p.id, MES],
      );
      const copiados = await q(
        `SELECT categoria_id, importe_limite, umbral_aviso FROM presupuestos
          WHERE usuario_id = $1 AND mes = $2 AND deleted_at IS NULL`,
        [p.id, MES],
      );

      expect(creados).toBe(3);
      expect(copiados).toHaveLength(3);
      const categoriaSuper = copiados.find(
        (f: { categoria_id: string }) => f.categoria_id === p.egresoId,
      );
      expect(Number(categoriaSuper.importe_limite)).toBe(500);
      expect(Number(categoriaSuper.umbral_aviso)).toBe(90);
    });

    it('si el mes anterior no tenía umbral, la copia usa 80', async () => {
      const p = await nuevaPersona();
      await presupuesto(p.id, { categoriaId: p.egresoId, mes: MES_ANTERIOR });

      await q('SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)', [
        p.id,
        MES,
      ]);
      const [fila] = await q(
        `SELECT umbral_aviso FROM presupuestos
          WHERE usuario_id = $1 AND mes = $2 AND categoria_id = $3`,
        [p.id, MES, p.egresoId],
      );
      expect(Number(fila.umbral_aviso)).toBe(80);
    });

    it('copiar dos veces no duplica: la segunda devuelve 0', async () => {
      const p = await nuevaPersona();
      await presupuesto(p.id, { categoriaId: p.egresoId, mes: MES_ANTERIOR });

      const primera = await q(
        'SELECT copiar_presupuestos_mes($1::UUID, $2::DATE) AS creados',
        [p.id, MES],
      );
      const segunda = await q(
        'SELECT copiar_presupuestos_mes($1::UUID, $2::DATE) AS creados',
        [p.id, MES],
      );
      const [{ n }] = await q(
        `SELECT COUNT(*)::INT AS n FROM presupuestos
          WHERE usuario_id = $1 AND mes = $2 AND deleted_at IS NULL`,
        [p.id, MES],
      );

      expect(primera[0].creados).toBe(1);
      expect(segunda[0].creados).toBe(0);
      expect(n).toBe(1);
    });

    it('no pisa un presupuesto que ya existe en el mes destino', async () => {
      const p = await nuevaPersona();
      await presupuesto(p.id, {
        categoriaId: p.egresoId,
        mes: MES_ANTERIOR,
        limite: 500,
      });
      const existente = await presupuesto(p.id, {
        categoriaId: p.egresoId,
        mes: MES,
        limite: 800,
      });

      await q('SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)', [
        p.id,
        MES,
      ]);

      expect(Number((await progreso(existente)).importe_limite)).toBe(800);
    });

    it('omite categorías archivadas, borradas y de otros usuarios; no copia borrados', async () => {
      const p = await nuevaPersona();
      const archivada = await categoriaNueva(p.id, 'Archivada despues');
      await presupuesto(p.id, { categoriaId: archivada, mes: MES_ANTERIOR });
      await q('UPDATE categorias SET archivada_en = now() WHERE id = $1', [
        archivada,
      ]);
      await presupuesto(p.id, {
        categoriaId: p.egresoId,
        mes: MES_ANTERIOR,
        limite: 900,
      });
      await q(
        `UPDATE presupuestos SET deleted_at = now()
          WHERE usuario_id = $1 AND mes = $2 AND categoria_id = $3`,
        [p.id, MES_ANTERIOR, p.egresoId],
      );
      await presupuesto(p.id, {
        categoriaId: null,
        mes: MES_ANTERIOR,
        limite: 1200,
      });

      const [{ copiar_presupuestos_mes: creados }] = await q(
        'SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)',
        [p.id, MES],
      );

      expect(creados).toBe(1);
      const copiados = await q(
        'SELECT categoria_id FROM presupuestos WHERE usuario_id = $1 AND mes = $2',
        [p.id, MES],
      );
      expect(copiados).toEqual([{ categoria_id: null }]);
    });

    it('sin presupuestos en el mes anterior devuelve 0', async () => {
      const p = await nuevaPersona();

      const [{ copiar_presupuestos_mes: creados }] = await q(
        'SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)',
        [p.id, MES_SIGUIENTE],
      );
      expect(creados).toBe(0);
    });

    it('mes NULL o que no es día 1 falla con 22023', async () => {
      const p = await nuevaPersona();

      expect(
        await codigoDe(
          q('SELECT copiar_presupuestos_mes($1::UUID, $2::DATE)', [
            p.id,
            '2026-06-15',
          ]),
        ),
      ).toBe('22023');
      expect(
        await codigoDe(
          q('SELECT copiar_presupuestos_mes($1::UUID, NULL::DATE)', [p.id]),
        ),
      ).toBe('22023');
    });
  });

  // Pendiente de decisión del owner (riesgo de doble conteo). Solo documenta el caso.
  it.todo(
    'PENDIENTE DE DECISIÓN: gasto manual "asado" en Comida (10.000) y transferencia externa por el mismo pago en Comida: hoy ambos cuentan y el presupuesto se duplica',
  );
});
