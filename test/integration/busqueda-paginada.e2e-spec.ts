import { INestApplication, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from '../support/app';

type Persona = Awaited<ReturnType<typeof crearPersona>>;
const NIVELES = ['log', 'warn', 'error', 'debug', 'verbose'] as const;

describe.each([
  ['cuentas', 'cuentas', 'CuentaEntity', 'cuenta'],
  ['categorias', 'categorias', 'CategoriaEntity', 'categoria'],
])('Búsqueda y paginación de %s', (ruta, clave, entidad) => {
  let app: INestApplication;
  let db: DataSource;
  let a: Persona;
  let b: Persona;
  const nombres = async (url: string, p: Persona = a) =>
    (await p.get(url).expect(200)).body.data[clave].map(
      (x: { nombre: string }) => x.nombre,
    );
  const meta = async (url: string, p: Persona = a) =>
    (await p.get(url).expect(200)).body.data.meta;
  const crear = (p: Persona, nombre: string) =>
    db.getRepository(entidad).save(
      entidad === 'CuentaEntity'
        ? {
            nombre,
            moneda: 'ARS',
            saldoInicial: 0,
            saldo: 0,
            usuario: { id: p.id },
          }
        : { nombre, tipo: 'Egreso', usuario: { id: p.id } },
    );

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await db.query('DELETE FROM movimientos');
    await db.query(`DELETE FROM ${clave}`);
    a = await crearPersona(app, db);
    b = await crearPersona(app, db);
    await db.query(`DELETE FROM ${clave}`);
  });

  describe('q', () => {
    beforeEach(async () => {
      for (const n of ['Banco Galicia', 'Efectivo', 'BANCO Nación', 'Ahorro'])
        await crear(a, n);
      await crear(b, 'Banco ajeno');
    });

    it('busca por parte del nombre, sin distinguir mayúsculas', async () => {
      expect(await nombres(`/${ruta}?q=banco`)).toEqual([
        'Banco Galicia',
        'BANCO Nación',
      ]);
      expect(await nombres(`/${ruta}?q=GALI`)).toEqual(['Banco Galicia']);
    });

    it('sin q o con q vacío devuelve todo el listado del usuario', async () => {
      expect(await nombres(`/${ruta}`)).toHaveLength(4);
      expect(await nombres(`/${ruta}?q=`)).toHaveLength(4);
      expect(await nombres(`/${ruta}?q=%20%20`)).toHaveLength(4);
    });

    it('no devuelve datos de otro usuario ni eliminados', async () => {
      expect(await nombres(`/${ruta}?q=ajeno`)).toEqual([]);
      expect(await nombres(`/${ruta}?q=ajeno`, b)).toEqual(['Banco ajeno']);
      await db.query(
        `UPDATE ${clave} SET deleted_at = now() WHERE nombre = 'Efectivo'`,
      );
      expect(await nombres(`/${ruta}?q=efectivo`)).toEqual([]);
    });

    it('% y _ se toman como texto, no como comodines', async () => {
      await crear(a, '100% real');
      expect(await nombres(`/${ruta}?q=%25`)).toEqual(['100% real']);
      expect(await nombres(`/${ruta}?q=_`)).toEqual([]);
    });

    it('una inyección SQL en q se trata como texto', async () => {
      expect(
        await nombres(`/${ruta}?q=${encodeURIComponent("' OR 1=1 --")}`),
      ).toEqual([]);
    });

    it('q de más de 100 caracteres responde 400 con mensaje claro', async () => {
      const res = await a.get(`/${ruta}?q=${'x'.repeat(101)}`).expect(400);
      expect(res.body.message.message ?? res.body.message).toEqual([
        'q debe tener entre 0 y 100 caracteres',
      ]);
    });
  });

  describe('paginación', () => {
    beforeEach(async () => {
      for (let i = 1; i <= 25; i++)
        await crear(a, `Item ${String(i).padStart(2, '0')}`);
    });

    it('por defecto: página 1 y 20 por página, con total', async () => {
      const lista = await nombres(`/${ruta}`);
      expect(lista).toHaveLength(20);
      expect(await meta(`/${ruta}`)).toEqual({
        itemsPerPage: 20,
        totalItems: 25,
        currentPage: 1,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
      });
    });

    it('las páginas son estables, ordenadas por nombre y sin repetir', async () => {
      const p1 = await nombres(`/${ruta}?page=1&limit=10`);
      const p2 = await nombres(`/${ruta}?page=2&limit=10`);
      const p3 = await nombres(`/${ruta}?page=3&limit=10`);
      expect([...p1, ...p2, ...p3]).toEqual(
        Array.from(
          { length: 25 },
          (_, i) => `Item ${String(i + 1).padStart(2, '0')}`,
        ),
      );
      expect((await meta(`/${ruta}?page=3&limit=10`)).hasNextPage).toBe(false);
    });

    it('el total refleja el filtro q', async () => {
      const m = await meta(`/${ruta}?q=item 2&limit=2`);
      expect(m.totalItems).toBe(6);
      expect(m.totalPages).toBe(3);
    });

    it('sin resultados o página fuera de rango sigue trayendo meta', async () => {
      expect(await meta(`/${ruta}?q=nada`)).toEqual({
        itemsPerPage: 20,
        totalItems: 0,
        currentPage: 1,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      });
      const fuera = await a.get(`/${ruta}?page=9&limit=10`).expect(200);
      expect(fuera.body.data[clave]).toEqual([]);
      expect(fuera.body.data.meta.totalItems).toBe(25);
      expect(fuera.body.data.meta.hasNextPage).toBe(false);
    });

    it('limit 50 es el máximo', async () => {
      await a.get(`/${ruta}?limit=50`).expect(200);
      const res = await a.get(`/${ruta}?limit=51`).expect(400);
      expect(JSON.stringify(res.body)).toContain(
        'limit debe estar entre 1 y 50',
      );
    });

    it.each([
      ['limit=0', 'limit debe estar entre 1 y 50'],
      ['limit=-3', 'limit debe estar entre 1 y 50'],
      ['limit=abc', 'limit debe estar entre 1 y 50'],
      ['limit=1.5', 'limit debe estar entre 1 y 50'],
      ['page=0', 'page debe estar entre 1 y 25'],
      ['page=-1', 'page debe estar entre 1 y 25'],
      ['page=26', 'page debe estar entre 1 y 25'],
      ['page=x', 'page debe estar entre 1 y 25'],
    ])('%s responde 400 con mensaje claro', async (consulta, mensaje) => {
      const res = await a.get(`/${ruta}?${consulta}`).expect(400);
      expect(JSON.stringify(res.body)).toContain(mensaje);
    });
  });

  describe('caché', () => {
    it('la clave incluye q, page y limit: una búsqueda no devuelve otra', async () => {
      for (const n of ['Alfa uno', 'Alfa dos', 'Beta uno']) await crear(a, n);
      expect(await nombres(`/${ruta}?q=alfa`)).toHaveLength(2);
      expect(await nombres(`/${ruta}?q=beta`)).toEqual(['Beta uno']);
      expect(await nombres(`/${ruta}`)).toHaveLength(3);
      expect(await nombres(`/${ruta}?q=alfa&limit=1`)).toHaveLength(1);
      expect(await nombres(`/${ruta}?q=alfa&limit=1&page=2`)).toEqual([
        'Alfa uno',
      ]);
      expect(await nombres(`/${ruta}?q=ALFA`)).toHaveLength(2);
    });

    it('una escritura invalida las búsquedas guardadas', async () => {
      await crear(a, 'Zeta uno');
      expect(await nombres(`/${ruta}?q=zeta`)).toHaveLength(1);
      const cuerpo =
        entidad === 'CuentaEntity'
          ? { nombre: 'Zeta dos', moneda: 'ARS', saldo: 0, tipo: 'Efectivo' }
          : { nombre: 'Zeta dos', tipo: 'Egreso' };
      await a.post(`/${ruta}`, cuerpo).expect(201);
      expect(await nombres(`/${ruta}?q=zeta`)).toHaveLength(2);
    });
  });

  describe('logs', () => {
    it('no registran el texto buscado, solo el módulo', async () => {
      const lineas: string[] = [];
      for (const nivel of NIVELES)
        jest
          .spyOn(Logger.prototype, nivel)
          .mockImplementation((m: unknown) => void lineas.push(String(m)));
      const original = process.env.LOG_LEVEL;
      process.env.LOG_LEVEL = 'todo';
      await a.get(`/${ruta}?q=Texto-Secreto-Buscado`).expect(200);
      process.env.LOG_LEVEL = original;
      jest.restoreAllMocks();
      expect(lineas.length).toBeGreaterThan(0);
      expect(lineas.join('\n')).not.toMatch(/Texto-Secreto|Secreto-Buscado/i);
      expect(lineas.join('\n')).toContain(`modulo=${clave}`);
    });
  });
});
