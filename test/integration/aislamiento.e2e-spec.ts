import { INestApplication } from '@nestjs/common';
import { cifrar } from '../support/cifrado';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';

describe('Aislamiento entre usuarios (FR-12)', () => {
  let app: INestApplication;
  let db: DataSource;
  type Persona = Awaited<ReturnType<typeof crearPersona>>;
  let a: Persona;
  let b: Persona;
  let movimientoId: string;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    a = await crearPersona(app, db);
    b = await crearPersona(app, db);
    await a
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'privado',
        movimiento: 100,
        categoria_id: a.egresoId,
        cuenta_id: a.cuentaId,
      })
      .expect(201);
    const fila = await db
      .getRepository('MovimientoEntity')
      .findOne({ where: { usuario: { id: a.id } } });
    movimientoId = fila.id;
  });

  const id = '00000000-0000-4000-8000-000000000000';

  it.each([
    ['get', '/movimientos'],
    ['get', `/movimientos/${id}`],
    ['post', '/movimientos'],
    ['put', `/movimientos/${id}`],
    ['delete', `/movimientos/${id}`],
    ['post', `/movimientos/${id}`],
    ['get', '/cuentas'],
    ['get', `/cuentas/${id}`],
    ['post', '/cuentas'],
    ['put', `/cuentas/${id}`],
    ['delete', `/cuentas/${id}`],
    ['post', `/cuentas/${id}`],
    ['get', '/categorias'],
    ['get', `/categorias/${id}`],
    ['post', '/categorias'],
    ['put', `/categorias/${id}`],
    ['delete', `/categorias/${id}`],
    ['post', `/categorias/${id}`],
    ['get', '/usuarios'],
    ['get', `/usuarios/${id}`],
    ['post', '/usuarios'],
    ['put', `/usuarios/${id}`],
    ['delete', `/usuarios/${id}`],
    ['post', `/usuarios/${id}`],
    ['get', '/auth/profile'],
  ])('AC-12.5: %s %s sin token responde 401', async (metodo, url) => {
    await request(app.getHttpServer())[metodo](url).expect(401);
  });

  it('AC-12.1: B no puede ver ni tocar el movimiento de A', async () => {
    const url = `/movimientos/${movimientoId}`;
    await b.get(url).expect(404);
    await b.put(url, { movimiento: 1 }).expect(404);
    await b.delete(url).expect(404);
    await a.delete(url).expect(200);
    await b.post(url).expect(404);
    expect(await saldoDe(db, a.cuentaId)).toBe(500);
  });

  it('AC-12.1: B no puede usar la cuenta ni la categoría de A', async () => {
    const base = {
      tipo: 'Egreso',
      estado: 1,
      fecha: '2026-12-01',
      concepto: 'intruso',
      movimiento: 1,
    };
    await b
      .post('/movimientos', {
        ...base,
        cuenta_id: a.cuentaId,
        categoria_id: b.egresoId,
      })
      .expect(404);
    await b
      .post('/movimientos', {
        ...base,
        cuenta_id: b.cuentaId,
        categoria_id: a.egresoId,
      })
      .expect(404);
    expect(await saldoDe(db, a.cuentaId)).toBe(400);
  });

  // Una cuenta con movimientos no se puede borrar (AC-01.4): se usa una vacía.
  const idCuentaVacia = async (p: Persona): Promise<string> => {
    await p
      .post('/cuentas', {
        nombre: 'Vacia',
        saldo: 0,
        moneda: 'ARS',
        tipo: 'Efectivo',
      })
      .expect(201);
    const res = await p.get('/cuentas').expect(200);
    return res.body.data.cuentas.find(
      (c: { nombre: string }) => c.nombre === 'Vacia',
    ).id;
  };

  it.each([
    ['cuentas', idCuentaVacia],
    // Con movimientos no se puede eliminar (AC-02.4): se usa una vacía.
    ['categorias', async (p: Persona) => p.ingresoId],
  ])('AC-12.1: B no puede ver ni tocar %s de A', async (ruta, propio) => {
    const url = `/${ruta}/${await propio(a)}`;
    await b.get(url).expect(404);
    await b.put(url, { nombre: 'robado' }).expect(404);
    await b.delete(url).expect(404);
    await a.get(url).expect(200);
    await a.delete(url).expect(200);
    await b.post(url).expect(404);
    await a.post(url).expect(200);
    const res = await a.get(url).expect(200);
    expect(res.body.data.nombre).not.toBe('robado');
  });

  it('AC-12.1: cada usuario lista solo lo suyo', async () => {
    const res = await b.get('/movimientos?page=1&limit=10').expect(200);
    expect(res.body.data.movimientos).toHaveLength(0);
    const cuentas = await b.get('/cuentas?page=1&limit=10').expect(200);
    expect(cuentas.body.data.cuentas.map((c) => c.id)).toEqual([b.cuentaId]);
  });

  it('usuarios: nadie lista, ve, edita ni borra a otros', async () => {
    await b.get('/usuarios').expect(403);
    await b.post('/usuarios', {}).expect(403);
    const url = `/usuarios/${a.id}`;
    await b.get(url).expect(404);
    await b
      .put(url, {})
      .set('X-Client-Data', cifrar({ nombre: 'robado' }))
      .expect(404);
    await b.delete(url).expect(404);
    await b.post(url).expect(404);
    const propio = await a.get(url).expect(200);
    expect(propio.body.data.nombre).toBe('Ana');
  });

  it('AC-12.2: las respuestas no exponen usuario, password ni token', async () => {
    const urls = [
      '/movimientos?page=1&limit=10',
      `/movimientos/${movimientoId}`,
      '/cuentas?page=1&limit=10',
      `/cuentas/${a.cuentaId}`,
      '/categorias?page=1&limit=10',
      `/categorias/${a.egresoId}`,
      `/usuarios/${a.id}`,
      '/auth/profile',
    ];
    for (const url of urls) {
      const pedido = a.get(url);
      if (url === '/auth/profile') pedido.set('X-Client-Data', cifrar({}));
      const res = await pedido.expect(200);
      const texto = JSON.stringify(res.body);
      expect(texto).not.toContain('hash-secreto');
      expect(texto).not.toContain('token-secreto');
      expect(texto).not.toContain(b.email);
      if (!url.startsWith('/usuarios') && url !== '/auth/profile') {
        expect(texto).not.toContain(a.email);
      }
    }
  });
});
