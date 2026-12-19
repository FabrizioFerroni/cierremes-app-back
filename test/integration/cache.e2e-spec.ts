import { INestApplication } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { DataSource } from 'typeorm';
import { cifrar } from '../support/cifrado';
import { crearApp, crearPersona } from '../support/app';

describe('Caché de lectura', () => {
  let app: INestApplication;
  let db: DataSource;
  type Persona = Awaited<ReturnType<typeof crearPersona>>;
  let a: Persona;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    a = await crearPersona(app, db);
  });

  const claves = async (): Promise<string[]> =>
    app.get(CACHE_MANAGER).store.keys();
  const movimiento = (p: Persona, concepto = 'super') => ({
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto,
    movimiento: 100,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
  });
  const listaCuentas = async (p: Persona) =>
    (await p.get('/cuentas').expect(200)).body.data.cuentas;
  const cuenta = async (p: Persona) =>
    (await p.get(`/cuentas/${p.cuentaId}`).expect(200)).body.data;
  const listaMovimientos = async (p: Persona) =>
    (await p.get('/movimientos').expect(200)).body.data.movimientos;
  const cambiarPorFuera = async (p: Persona) => {
    await db.query(`UPDATE cuentas SET nombre = 'por fuera' WHERE id = $1`, [
      p.cuentaId,
    ]);
  };

  it('el listado y el saldo de cuentas salen de la caché', async () => {
    const lista = await listaCuentas(a);
    const una = await cuenta(a);
    await cambiarPorFuera(a);
    expect(await listaCuentas(a)).toEqual(lista);
    expect(await cuenta(a)).toEqual(una);
  });

  it('el listado de movimientos sale de la caché', async () => {
    await a.post('/movimientos', movimiento(a)).expect(201);
    const lista = await listaMovimientos(a);
    await db.query(`UPDATE movimientos SET concepto = 'por fuera'`);
    expect(await listaMovimientos(a)).toEqual(lista);
  });

  it('las claves llevan el usuario y no mezclan datos', async () => {
    const b = await crearPersona(app, db);
    const deA = await listaCuentas(a);
    const deB = await listaCuentas(b);
    expect(deA[0].id).toBe(a.cuentaId);
    expect(deB[0].id).toBe(b.cuentaId);
    expect(await claves()).toEqual(
      expect.arrayContaining([`cuentas:${a.id}`, `cuentas:${b.id}`]),
    );
    // Con la caché de A llena, B tampoco puede leer su cuenta.
    await cuenta(a);
    await b.get(`/cuentas/${a.cuentaId}`).expect(404);
  });

  it('cada página se guarda por separado', async () => {
    await a.post('/movimientos', movimiento(a, 'uno')).expect(201);
    await a.post('/movimientos', movimiento(a, 'dos')).expect(201);
    const pagina = async (n: number) =>
      (await a.get(`/movimientos?page=${n}&limit=1`).expect(200)).body.data
        .movimientos[0].id;
    expect(await pagina(1)).not.toBe(await pagina(2));
  });

  it('crear, editar, borrar y restaurar un movimiento invalida', async () => {
    expect(await listaMovimientos(a)).toHaveLength(0);
    expect((await cuenta(a)).saldo).toEqual(500);

    await a.post('/movimientos', movimiento(a)).expect(201);
    const [fila] = await listaMovimientos(a);
    expect((await cuenta(a)).saldo).toEqual(400);

    const url = `/movimientos/${fila.id}`;
    await a.put(url, { movimiento: 50 }).expect(200);
    expect((await listaMovimientos(a))[0].movimiento).toEqual(50);
    expect((await cuenta(a)).saldo).toEqual(450);
    expect((await listaCuentas(a))[0].saldo).toEqual(450);

    await a.delete(url).expect(200);
    expect(await listaMovimientos(a)).toHaveLength(0);
    expect((await cuenta(a)).saldo).toEqual(500);

    await a.post(url).expect(200);
    expect(await listaMovimientos(a)).toHaveLength(1);
    expect((await cuenta(a)).saldo).toEqual(450);
  });

  it('crear, editar, borrar y restaurar una cuenta invalida', async () => {
    await a.post('/movimientos', movimiento(a)).expect(201);
    await listaCuentas(a);
    await listaMovimientos(a);

    await a
      .post('/cuentas', {
        nombre: 'Banco',
        saldo: 10,
        moneda: 'ARS',
        tipo: 'Efectivo',
      })
      .expect(201);
    const lista = await listaCuentas(a);
    expect(lista).toHaveLength(2);

    const url = `/cuentas/${a.cuentaId}`;
    await a.put(url, { nombre: 'Renombrada' }).expect(200);
    expect((await cuenta(a)).nombre).toBe('Renombrada');
    expect((await listaMovimientos(a))[0].cuenta.nombre).toBe('Renombrada');

    // La cuenta con movimientos no se borra (AC-01.4): se borra la vacía.
    const urlVacia = `/cuentas/${lista.find((c) => c.nombre === 'Banco').id}`;
    await a.delete(urlVacia).expect(200);
    await a.get(urlVacia).expect(404);
    expect(await listaCuentas(a)).toHaveLength(1);

    await a.post(urlVacia).expect(200);
    expect(await listaCuentas(a)).toHaveLength(2);
    await a.get(urlVacia).expect(200);
  });

  it('editar una categoría invalida el listado de movimientos', async () => {
    await a.post('/movimientos', movimiento(a)).expect(201);
    await listaMovimientos(a);
    await a.put(`/categorias/${a.egresoId}`, { nombre: 'Comida' }).expect(200);
    expect((await listaMovimientos(a))[0].categoria.nombre).toBe('Comida');
  });

  it('las claves vencen como máximo en 60 s', async () => {
    const set = jest.spyOn(app.get(CACHE_MANAGER) as any, 'set');
    await listaCuentas(a);
    await cuenta(a);
    await listaMovimientos(a);
    expect(set.mock.calls.length).toBeGreaterThan(0);
    for (const llamada of set.mock.calls) expect(llamada[2]).toBe(60_000);
    set.mockRestore();
  });

  it('no guarda contraseñas ni tokens', async () => {
    await a.post('/movimientos', movimiento(a)).expect(201);
    await listaCuentas(a);
    await cuenta(a);
    await listaMovimientos(a);
    await a.get('/auth/profile').set('X-Client-Data', cifrar({})).expect(200);
    const cache = app.get(CACHE_MANAGER);
    const todo = JSON.stringify(
      await Promise.all((await claves()).map((k) => cache.get(k))),
    );
    expect(todo).not.toContain('hash-secreto');
    expect(todo).not.toContain('token-secreto');
  });
});
