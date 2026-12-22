import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';

// FR-04 (issue #37). Pruebas escritas antes del código: deben fallar hasta
// que exista GET /movimientos/mensual con período, resumen y filtros.
// AC-04.6 (inicio de mes el día 5) queda pendiente: depende de FR-11 y no tiene prueba.
const PAGADO = 1;
const PENDIENTE = 0;
const ZONA = 'America/Argentina/Cordoba';
const RUTA = '/movimientos/mensual';

const hoyEnCordoba = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const ultimoDia = (mes: string) => {
  const [anio, numero] = mes.split('-').map(Number);
  return String(new Date(Date.UTC(anio, numero, 0)).getUTCDate()).padStart(
    2,
    '0',
  );
};

describe('FR-04 Vista mensual (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const crearCategoria = async (
    p: Persona,
    tipo: 'Ingreso' | 'Egreso',
    nombre: string,
  ) => {
    const categoria = await db
      .getRepository('CategoriaEntity')
      .save({ nombre, tipo, usuario: { id: p.id } });
    return categoria.id as string;
  };

  const otraCuenta = async (p: Persona) =>
    (await crearCuenta(db, p.id, 0)).id as string;

  /** Alta por la API; devuelve el id de la fila creada. */
  const alta = async (p: Persona, extra: Record<string, unknown>) => {
    const base = {
      tipo: 'Egreso',
      estado: PAGADO,
      fecha: '2026-12-01',
      concepto: 'compra',
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: p.cuentaId,
    };
    await p.post('/movimientos', { ...base, ...extra }).expect(201);
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila.id as string;
  };

  const egreso = (p: Persona, extra: Record<string, unknown> = {}) =>
    alta(p, { tipo: 'Egreso', categoria_id: p.egresoId, ...extra });

  const ingreso = (p: Persona, extra: Record<string, unknown> = {}) =>
    alta(p, { tipo: 'Ingreso', categoria_id: p.ingresoId, ...extra });

  const mensual = (p: Persona, query = '') =>
    p.get(query ? `${RUTA}?${query}` : RUTA);

  const datos = async (p: Persona, query = '') =>
    (await mensual(p, query).expect(200)).body.data;

  const ids = (r: { movimientos: { id: string }[] }) =>
    r.movimientos.map((m) => m.id);

  /** Recorre todas las páginas de la consulta y devuelve el detalle completo. */
  const todasLasPaginas = async (p: Persona, query: string) => {
    const primera = await datos(p, `${query}&limit=2&page=1`);
    const filas = [...primera.movimientos];
    for (let pag = 2; pag <= primera.meta.totalPages; pag++) {
      const r = await datos(p, `${query}&limit=2&page=${pag}`);
      filas.push(...r.movimientos);
    }
    return filas;
  };

  describe('período y estado vacío', () => {
    it('AC-04.1: sin mes, muestra el mes actual de Córdoba con sus totales', async () => {
      const p = await crearPersona(app, db, 10000);
      const hoy = hoyEnCordoba();
      await ingreso(p, { fecha: hoy, movimiento: 300 });
      await egreso(p, { fecha: hoy, movimiento: 100 });

      const r = await datos(p);

      expect(r.periodo).toEqual({
        desde: `${hoy.slice(0, 7)}-01`,
        hasta: `${hoy.slice(0, 7)}-${ultimoDia(hoy.slice(0, 7))}`,
      });
      expect(r.resumen.ingresosPagados).toBe(300);
      expect(r.resumen.egresosPagados).toBe(100);
      expect(r.resumen.neto).toBe(200);
    });

    it('AC-04.2: un mes sin movimientos da totales en 0, lista vacía y sin error', async () => {
      const p = await crearPersona(app, db, 10000);

      const r = await datos(p, 'mes=2030-03');

      expect(r.resumen).toEqual({
        ingresosPagados: 0,
        egresosPagados: 0,
        neto: 0,
        pendientes: 0,
        variacionPct: null,
      });
      expect(r.movimientos).toEqual([]);
      expect(r.meta.totalItems).toBe(0);
    });

    it('el período va del día 1 al último día, incluido febrero bisiesto, y deja fuera los días vecinos', async () => {
      const p = await crearPersona(app, db, 10000);
      // Fechas pasadas: CM008 rechaza fechas futuras en estado Pagado.
      await egreso(p, { fecha: '2024-01-31', concepto: 'antes' });
      await egreso(p, { fecha: '2024-02-29', concepto: 'ultimo dia' });
      await egreso(p, { fecha: '2024-03-01', concepto: 'despues' });

      const r = await datos(p, 'mes=2024-02');

      expect(r.periodo).toEqual({ desde: '2024-02-01', hasta: '2024-02-29' });
      expect(
        r.movimientos.map((m: { concepto: string }) => m.concepto),
      ).toEqual(['ultimo dia']);
    });

    it('la lista va ordenada por fecha descendente', async () => {
      const p = await crearPersona(app, db, 10000);
      const a = await egreso(p, { fecha: '2026-12-03' });
      const b = await egreso(p, { fecha: '2026-12-20' });
      const c = await egreso(p, { fecha: '2026-12-11' });

      const r = await datos(p, 'mes=2026-12');

      expect(ids(r)).toEqual([b, c, a]);
    });
  });

  describe('resumen', () => {
    it('suma ingresos y egresos pagados, neto y pendientes; excluye borrados e internas', async () => {
      const p = await crearPersona(app, db, 100000);
      const fecha = '2026-12-05';
      await ingreso(p, { fecha, movimiento: 500 });
      await egreso(p, { fecha, movimiento: 120 });
      await egreso(p, { fecha, movimiento: 30 });
      await egreso(p, {
        fecha,
        movimiento: 75,
        contraparte: 'Juan Pérez',
        transferencia_tipo: 'externa',
      });
      await egreso(p, { fecha, movimiento: 40, estado: PENDIENTE });
      await ingreso(p, { fecha, movimiento: 60, estado: PENDIENTE });
      await ingreso(p, {
        fecha,
        movimiento: 200,
        transferencia_tipo: 'interna',
      });
      await egreso(p, {
        fecha,
        movimiento: 200,
        transferencia_tipo: 'interna',
      });
      const borrado = await egreso(p, { fecha, movimiento: 999 });
      const del = await p.delete(`/movimientos/${borrado}`);
      expect(del.status).toBeLessThan(300);

      const { resumen } = await datos(p, 'mes=2026-12');

      expect(resumen.ingresosPagados).toBe(500);
      expect(resumen.egresosPagados).toBe(225);
      expect(resumen.neto).toBe(275);
      expect(resumen.pendientes).toBe(20);
    });

    it('AC-04.4: el neto coincide con la suma del detalle (todas las páginas) y con GET /movimientos/total', async () => {
      const p = await crearPersona(app, db, 100000);
      await ingreso(p, { fecha: '2026-12-02', movimiento: 500 });
      await egreso(p, { fecha: '2026-12-04', movimiento: 120 });
      await egreso(p, {
        fecha: '2026-12-06',
        movimiento: 75,
        contraparte: 'Juan Pérez',
        transferencia_tipo: 'externa',
      });
      await egreso(p, {
        fecha: '2026-12-08',
        movimiento: 40,
        estado: PENDIENTE,
      });
      await ingreso(p, {
        fecha: '2026-12-09',
        movimiento: 200,
        transferencia_tipo: 'interna',
      });
      await egreso(p, {
        fecha: '2026-12-09',
        movimiento: 200,
        transferencia_tipo: 'interna',
      });

      const r = await datos(p, 'mes=2026-12');
      const detalle = await todasLasPaginas(p, 'mes=2026-12');
      const netoDelDetalle = detalle
        .filter((f) => f.estado === PAGADO && f.transferenciaTipo !== 'interna')
        .reduce(
          (suma, f) =>
            suma + (f.tipo === 'Ingreso' ? f.movimiento : -f.movimiento),
          0,
        );
      const total = (await p.get('/movimientos/total?mes=2026-12').expect(200))
        .body.data;

      expect(detalle.length).toBe(r.meta.totalItems);
      expect(r.resumen.neto).toBe(netoDelDetalle);
      expect(r.resumen.neto).toBe(total.total);
    });

    it('variación: porcentaje del neto contra el mes anterior, con signo', async () => {
      const p = await crearPersona(app, db, 100000);
      // Meses ya pasados: CM008 rechaza fechas futuras en estado Pagado.
      await ingreso(p, { fecha: '2025-11-10', movimiento: 200 });
      await ingreso(p, { fecha: '2025-12-10', movimiento: 300 });
      await ingreso(p, { fecha: '2026-01-10', movimiento: 300 });
      await egreso(p, { fecha: '2026-02-10', movimiento: 150 });
      await egreso(p, { fecha: '2026-04-10', movimiento: 100 });
      await egreso(p, { fecha: '2026-05-10', movimiento: 50 });

      expect((await datos(p, 'mes=2025-12')).resumen.variacionPct).toBe(50);
      expect((await datos(p, 'mes=2026-02')).resumen.variacionPct).toBe(-150);
      expect((await datos(p, 'mes=2026-05')).resumen.variacionPct).toBe(50);
    });
  });

  describe('filtros', () => {
    /** Mismos datos para todos los filtros: 2026-12 con cuatro movimientos. */
    const datosBase = async () => {
      const p = await crearPersona(app, db, 100000);
      const ferreteria = await crearCategoria(p, 'Egreso', 'Ferretería');
      const cuenta2 = await otraCuenta(p);
      const cafe = await egreso(p, {
        concepto: 'café con medialunas',
        movimiento: 100,
        fecha: '2026-12-02',
      });
      const clavos = await egreso(p, {
        concepto: 'clavos',
        movimiento: 40,
        fecha: '2026-12-03',
        categoria_id: ferreteria,
      });
      const sueldo = await ingreso(p, {
        concepto: 'sueldo diciembre',
        movimiento: 1000,
        fecha: '2026-12-01',
      });
      // Otra categoría: si compartiera Super, "café" + Super devolvería dos.
      const cafeteria = await crearCategoria(p, 'Egreso', 'Cafetería');
      const cafePendiente = await egreso(p, {
        concepto: 'café en otra cuenta',
        movimiento: 30,
        fecha: '2026-12-04',
        estado: PENDIENTE,
        cuenta_id: cuenta2,
        categoria_id: cafeteria,
      });
      return { p, ferreteria, cuenta2, cafe, clavos, sueldo, cafePendiente };
    };

    it('concepto: texto sin distinguir mayúsculas', async () => {
      const { p, clavos } = await datosBase();
      expect(ids(await datos(p, 'mes=2026-12&concepto=CLAVOS'))).toEqual([
        clavos,
      ]);
    });

    it('concepto: devuelve todos los que contienen el texto, en orden de fecha', async () => {
      const { p, cafe, cafePendiente } = await datosBase();
      const r = await datos(
        p,
        `mes=2026-12&concepto=${encodeURIComponent('café')}`,
      );
      expect(ids(r)).toEqual([cafePendiente, cafe]);
    });

    it('cuenta: solo movimientos de esa cuenta', async () => {
      const { p, cuenta2, cafePendiente } = await datosBase();
      expect(ids(await datos(p, `mes=2026-12&cuenta_id=${cuenta2}`))).toEqual([
        cafePendiente,
      ]);
    });

    it('categoría: solo esa categoría, y los totales se recalculan con el filtro (AC-04.3)', async () => {
      const { p, ferreteria, clavos } = await datosBase();
      const r = await datos(p, `mes=2026-12&categoria_id=${ferreteria}`);
      expect(ids(r)).toEqual([clavos]);
      expect(r.resumen.egresosPagados).toBe(40);
      expect(r.resumen.ingresosPagados).toBe(0);
    });

    it('tipo: solo ingresos, con sus totales', async () => {
      const { p, sueldo } = await datosBase();
      const r = await datos(p, 'mes=2026-12&tipo=Ingreso');
      expect(ids(r)).toEqual([sueldo]);
      expect(r.resumen.ingresosPagados).toBe(1000);
      expect(r.resumen.egresosPagados).toBe(0);
    });

    it('estado: pendientes; el neto de pendientes queda en pendientes', async () => {
      const { p, cafePendiente } = await datosBase();
      const r = await datos(p, 'mes=2026-12&estado=0');
      expect(ids(r)).toEqual([cafePendiente]);
      expect(r.resumen.pendientes).toBe(-30);
    });

    it('estado: pagados', async () => {
      const { p, clavos, cafe, sueldo } = await datosBase();
      expect(ids(await datos(p, 'mes=2026-12&estado=1'))).toEqual([
        clavos,
        cafe,
        sueldo,
      ]);
    });

    it('filtros combinables: concepto y categoría se cruzan (AND)', async () => {
      const { p, cafe } = await datosBase();
      const r = await datos(
        p,
        `mes=2026-12&concepto=${encodeURIComponent('café')}&categoria_id=${p.egresoId}`,
      );
      expect(ids(r)).toEqual([cafe]);
      expect(r.resumen.egresosPagados).toBe(100);
    });

    it('filtros combinables: concepto y estado pendiente', async () => {
      const { p, cafePendiente } = await datosBase();
      expect(
        ids(
          await datos(
            p,
            `mes=2026-12&concepto=${encodeURIComponent('café')}&estado=0`,
          ),
        ),
      ).toEqual([cafePendiente]);
    });

    it('sin coincidencias: lista vacía y totales en 0', async () => {
      const { p } = await datosBase();
      const r = await datos(p, 'mes=2026-12&concepto=inexistente');
      expect(r.movimientos).toEqual([]);
      expect(r.resumen.neto).toBe(0);
    });

    it('los filtros se conservan al paginar: páginas disjuntas y completas', async () => {
      const p = await crearPersona(app, db, 100000);
      const creados: string[] = [];
      for (let dia = 5; dia <= 9; dia++) {
        creados.push(await egreso(p, { fecha: `2026-12-0${dia}` }));
      }
      await egreso(p, {
        fecha: '2026-12-06',
        concepto: 'otra',
        categoria_id: await crearCategoria(p, 'Egreso', 'Otra'),
      });

      const query = 'mes=2026-12&concepto=compra';
      const pag1 = await datos(p, `${query}&limit=2&page=1`);
      const pag2 = await datos(p, `${query}&limit=2&page=2`);
      const pag3 = await datos(p, `${query}&limit=2&page=3`);
      const todos = [...ids(pag1), ...ids(pag2), ...ids(pag3)];

      expect(pag1.meta.totalItems).toBe(5);
      expect(pag1.meta.totalPages).toBe(3);
      expect(pag3.meta.hasNextPage).toBe(false);
      expect(new Set(todos).size).toBe(5);
      expect(todos.sort()).toEqual([...creados].sort());
    });

    it('AC-04.5: al cambiar de mes, el filtro sigue aplicado y los totales cambian', async () => {
      const p = await crearPersona(app, db, 100000);
      const super1 = p.egresoId;
      const ferreteria = await crearCategoria(p, 'Egreso', 'Ferretería');
      const nov = await egreso(p, {
        fecha: '2026-11-15',
        movimiento: 100,
        categoria_id: super1,
      });
      const dic = await egreso(p, {
        fecha: '2026-12-15',
        movimiento: 250,
        categoria_id: super1,
      });
      await egreso(p, {
        fecha: '2026-12-16',
        movimiento: 40,
        categoria_id: ferreteria,
      });

      const enDic = await datos(p, `mes=2026-12&categoria_id=${super1}`);
      const enNov = await datos(p, `mes=2026-11&categoria_id=${super1}`);

      expect(ids(enDic)).toEqual([dic]);
      expect(enDic.resumen.egresosPagados).toBe(250);
      expect(ids(enNov)).toEqual([nov]);
      expect(enNov.resumen.egresosPagados).toBe(100);
      expect(enNov.periodo.desde).toBe('2026-11-01');
    });

    it('la caché no mezcla meses ni filtros, y se actualiza tras un alta', async () => {
      const p = await crearPersona(app, db, 100000);
      await egreso(p, { fecha: '2026-12-02' });
      await ingreso(p, { fecha: '2026-12-03' });

      expect((await datos(p, 'mes=2026-12')).movimientos).toHaveLength(2);
      expect(
        (await datos(p, 'mes=2026-12&tipo=Ingreso')).movimientos,
      ).toHaveLength(1);
      expect((await datos(p, 'mes=2026-11')).movimientos).toHaveLength(0);

      await egreso(p, { fecha: '2026-12-04' });
      expect((await datos(p, 'mes=2026-12')).movimientos).toHaveLength(3);
    });

    it('aislamiento: no suma movimientos de otro usuario', async () => {
      const p = await crearPersona(app, db, 100000);
      const otro = await crearPersona(app, db, 100000);
      await ingreso(otro, { fecha: '2026-12-10', movimiento: 9999 });

      const r = await datos(p, 'mes=2026-12');
      expect(r.resumen.ingresosPagados).toBe(0);
      expect(r.movimientos).toEqual([]);
    });
  });

  describe('validación de parámetros', () => {
    // Un 400 de la ruta :id (UUID inválido) tampoco sirve: el mensaje debe
    // nombrar el parámetro que está mal, si no la prueba pasa por accidente.
    it.each([
      ['mes=2026-13', /\bmes\b/],
      ['mes=2026/12', /\bmes\b/],
      ['mes=2026-12&tipo=Otro', /\btipo\b/],
      ['mes=2026-12&estado=2', /\bestado\b/],
      ['mes=2026-12&cuenta_id=no-uuid', /cuenta_id/],
    ])('rechaza %s con 400 que nombra el campo', async (query, campo) => {
      const p = await crearPersona(app, db);
      const { body } = await mensual(p, query).expect(400);
      expect(JSON.stringify(body)).toMatch(campo);
      expect(JSON.stringify(body)).not.toMatch(/uuid is expected/i);
    });
  });

  describe('rendimiento', () => {
    it('AC-04.3: filtrar por categoría con 5.000 movimientos responde en menos de 1 s', async () => {
      const p = await crearPersona(app, db, 100000000);
      await db.query(
        `INSERT INTO movimientos (usuario_id, cuenta_id, categoria_id, tipo, estado, fecha, concepto, importe)
         SELECT $1, $2, $3, 'Egreso', 1, DATE '2026-12-01' + (g % 21), 'lote ' || g, 10
         FROM generate_series(1, 5000) g`,
        [p.id, p.cuentaId, p.egresoId],
      );

      const inicio = Date.now();
      const r = await datos(p, `mes=2026-12&categoria_id=${p.egresoId}`);
      const duracion = Date.now() - inicio;

      expect(duracion).toBeLessThan(1000);
      expect(r.meta.totalItems).toBe(5000);
      expect(r.resumen.egresosPagados).toBe(50000);
    });
  });

  // Cuentas y categorías archivadas: el listado mensual usa inner join con
  // inclusión de borrados lógicos, así que el movimiento sigue apareciendo
  // con su cuenta y categoría completas, y suma en el resumen.
  describe('cuentas y categorías archivadas', () => {
    const nombreDe = async (tabla: 'cuentas' | 'categorias', id: string) =>
      (await db.query(`SELECT nombre FROM ${tabla} WHERE id = $1`, [id]))[0]
        .nombre as string;

    const borrarLogico = (tabla: 'cuentas' | 'categorias', id: string) =>
      db.query(`UPDATE ${tabla} SET deleted_at = now() WHERE id = $1`, [id]);

    const archivar = async (
      p: Persona,
      tabla: 'cuentas' | 'categorias',
      id: string,
    ) => {
      const ruta = tabla === 'cuentas' ? 'cuentas' : 'categorias';
      await p.post(`/${ruta}/${id}/archivar`).expect((res) => {
        expect(res.status).toBeLessThan(300);
      });
    };

    // Omitido: el borrado lógico con movimientos está prohibido por la base
    // (trg_cuentas_no_borrar_con_movimientos, CM002). Pendiente de decisión.
    it.skip('cuenta con borrado lógico: el movimiento aparece con su cuenta y suma en el resumen', async () => {
      const p = await crearPersona(app, db, 100000);
      const cuentaId = await otraCuenta(p);
      const nombre = await nombreDe('cuentas', cuentaId);
      const id = await alta(p, {
        tipo: 'Ingreso',
        categoria_id: p.ingresoId,
        cuenta_id: cuentaId,
        movimiento: 250,
        fecha: '2026-12-03',
        concepto: 'cuenta borrada',
      });
      await borrarLogico('cuentas', cuentaId);

      const r = await datos(p, 'mes=2026-12');

      const fila = r.movimientos.find((m: { id: string }) => m.id === id);
      expect(fila).toBeDefined();
      expect(fila.cuenta.id).toBe(cuentaId);
      expect(fila.cuenta.nombre).toBe(nombre);
      expect(fila.categoria).toBeTruthy();
      expect(r.resumen.ingresosPagados).toBe(250);
      expect(r.resumen.neto).toBe(250);
    });

    // Omitido: el borrado lógico con movimientos está prohibido por la base
    // (trg_categorias_no_borrar_con_movimientos, CM004). Pendiente de decisión.
    it.skip('categoría con borrado lógico: el movimiento aparece con su categoría y suma en el resumen', async () => {
      const p = await crearPersona(app, db, 100000);
      const categoriaId = await crearCategoria(
        p,
        'Egreso',
        'Categoría borrada',
      );
      const nombre = await nombreDe('categorias', categoriaId);
      const id = await alta(p, {
        tipo: 'Egreso',
        categoria_id: categoriaId,
        movimiento: 80,
        fecha: '2026-12-04',
        concepto: 'categoría borrada',
      });
      await borrarLogico('categorias', categoriaId);

      const r = await datos(p, 'mes=2026-12');

      const fila = r.movimientos.find((m: { id: string }) => m.id === id);
      expect(fila).toBeDefined();
      expect(fila.categoria.id).toBe(categoriaId);
      expect(fila.categoria.nombre).toBe(nombre);
      expect(fila.cuenta).toBeTruthy();
      expect(r.resumen.egresosPagados).toBe(80);
      expect(r.resumen.neto).toBe(-80);
    });

    it('cuenta archivada (archivada_en): el movimiento aparece con su cuenta y suma en el resumen', async () => {
      const p = await crearPersona(app, db, 100000);
      const cuentaId = await otraCuenta(p);
      const nombre = await nombreDe('cuentas', cuentaId);
      const id = await alta(p, {
        tipo: 'Egreso',
        categoria_id: p.egresoId,
        cuenta_id: cuentaId,
        movimiento: 60,
        fecha: '2026-12-06',
        concepto: 'cuenta archivada',
      });
      await archivar(p, 'cuentas', cuentaId);

      const r = await datos(p, 'mes=2026-12');

      const fila = r.movimientos.find((m: { id: string }) => m.id === id);
      expect(fila).toBeDefined();
      expect(fila.cuenta.id).toBe(cuentaId);
      expect(fila.cuenta.nombre).toBe(nombre);
      expect(r.resumen.egresosPagados).toBe(60);
      expect(r.resumen.neto).toBe(-60);
    });

    it('categoría archivada (archivada_en): el movimiento aparece con su categoría y suma en el resumen', async () => {
      const p = await crearPersona(app, db, 100000);
      const categoriaId = await crearCategoria(
        p,
        'Ingreso',
        'Categoría archivada',
      );
      const nombre = await nombreDe('categorias', categoriaId);
      const id = await alta(p, {
        tipo: 'Ingreso',
        categoria_id: categoriaId,
        movimiento: 90,
        fecha: '2026-12-07',
        concepto: 'categoría archivada',
      });
      await archivar(p, 'categorias', categoriaId);

      const r = await datos(p, 'mes=2026-12');

      const fila = r.movimientos.find((m: { id: string }) => m.id === id);
      expect(fila).toBeDefined();
      expect(fila.categoria.id).toBe(categoriaId);
      expect(fila.categoria.nombre).toBe(nombre);
      expect(r.resumen.ingresosPagados).toBe(90);
      expect(r.resumen.neto).toBe(90);
    });
  });

  // AC-04.6 (inicio de mes el día 5): fuera de alcance de FR-04, depende de FR-11.
  it.todo(
    'AC-04.6: con inicio de mes el día 5, un movimiento del 4 de diciembre pertenece al período "5 nov – 4 dic" (pendiente, FR-11)',
  );
});
