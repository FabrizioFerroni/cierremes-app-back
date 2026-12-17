import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';

const cuentaNueva = (extra: object = {}) => ({
  nombre: 'Banco Galicia',
  saldo: 1000,
  moneda: 'ARS',
  tipo: 'Cuenta Bancaria',
  ...extra,
});

describe('Cuentas (FR-01)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const idDe = async (p: Persona, nombre: string) => {
    const [fila] = await db.query(
      'SELECT id FROM cuentas WHERE usuario_id = $1 AND nombre = $2',
      [p.id, nombre],
    );
    return fila.id as string;
  };

  const egreso = (p: Persona, cuentaId: string) =>
    p.post('/movimientos', {
      tipo: 'Egreso',
      estado: 1,
      fecha: '2026-12-01',
      concepto: 'compra',
      movimiento: 100,
      categoria_id: p.egresoId,
      cuenta_id: cuentaId,
    });

  describe('AC-01.1 nombre único por usuario', () => {
    it('rechaza el mismo nombre sin distinguir mayúsculas, con mensaje claro', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const res = await p
        .post('/cuentas', cuentaNueva({ nombre: 'BANCO GALICIA' }))
        .expect(400);
      expect(res.body.message.message).toBe(
        'La cuenta con ese nombre ya esta registrada, por favor ingrese otro',
      );
    });

    it('otro usuario puede usar el mismo nombre', async () => {
      const a = await crearPersona(app, db);
      const b = await crearPersona(app, db);
      await a.post('/cuentas', cuentaNueva()).expect(201);
      await b.post('/cuentas', cuentaNueva()).expect(201);
    });
  });

  describe('AC-01.2 y AC-01.5 saldo calculado', () => {
    it('saldo inicial 1.000 + ingreso pagado 500 = 1.500, y coincide con el detalle', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await p
        .post('/movimientos', {
          tipo: 'Ingreso',
          estado: 1,
          fecha: '2026-12-01',
          concepto: 'sueldo',
          movimiento: 500,
          categoria_id: p.ingresoId,
          cuenta_id: id,
        })
        .expect(201);
      await egreso(p, id).expect(201);
      await p
        .post('/movimientos', {
          tipo: 'Egreso',
          estado: 0,
          fecha: '2026-12-02',
          concepto: 'pendiente',
          movimiento: 70,
          categoria_id: p.egresoId,
          cuenta_id: id,
        })
        .expect(201);

      const [{ detalle }] = await db.query(
        `SELECT c.saldo_inicial
              + COALESCE(SUM(CASE WHEN m.estado = 1 AND m.tipo = 'Ingreso' THEN m.importe END), 0)
              - COALESCE(SUM(CASE WHEN m.estado = 1 AND m.tipo = 'Egreso' THEN m.importe END), 0) AS detalle
           FROM cuentas c LEFT JOIN movimientos m ON m.cuenta_id = c.id AND m.deleted_at IS NULL
          WHERE c.id = $1 GROUP BY c.id`,
        [id],
      );
      expect(await saldoDe(db, id)).toBe(1400);
      expect(Number(detalle)).toBe(1400);
    });

    it('el saldo no se edita a mano al crear ni al editar', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await p.put(`/cuentas/${id}`, { saldo: 99999 }).expect(200);
      expect(await saldoDe(db, id)).toBe(1000);
    });
  });

  describe('AC-01.4 eliminar una cuenta con movimientos', () => {
    it('lo impide y ofrece archivarla', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await egreso(p, id).expect(201);

      const res = await p.delete(`/cuentas/${id}`).expect(409);
      expect(res.body.message.message).toBe(
        'No se puede eliminar una cuenta con movimientos. Archivala para conservar su historial.',
      );
      const [fila] = await db.query(
        'SELECT deleted_at FROM cuentas WHERE id = $1',
        [id],
      );
      expect(fila.deleted_at).toBeNull();
    });

    it('una cuenta sin movimientos sí se elimina', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await p.delete(`/cuentas/${id}`).expect(200);
    });
  });

  describe('AC-01.6 cambiar la moneda', () => {
    it('con movimientos se rechaza y pide crear otra cuenta', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await egreso(p, id).expect(201);

      const res = await p.put(`/cuentas/${id}`, { moneda: 'USD' }).expect(400);
      expect(res.body.message.message).toBe(
        'No se puede cambiar la moneda de una cuenta con movimientos. Creá otra cuenta en esa moneda.',
      );
      const [fila] = await db.query(
        'SELECT moneda FROM cuentas WHERE id = $1',
        [id],
      );
      expect(fila.moneda).toBe('ARS');
    });

    it('sin movimientos se puede cambiar', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await p.put(`/cuentas/${id}`, { moneda: 'USD' }).expect(200);
      const [fila] = await db.query(
        'SELECT moneda FROM cuentas WHERE id = $1',
        [id],
      );
      expect(fila.moneda).toBe('USD');
    });

    it('enviar la misma moneda con movimientos no es un cambio', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      const id = await idDe(p, 'Banco Galicia');
      await egreso(p, id).expect(201);
      await p.put(`/cuentas/${id}`, { moneda: 'ARS' }).expect(200);
    });
  });
});
