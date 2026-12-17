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

  describe('AC-01.3 archivar', () => {
    const listar = async (p: Persona, query = '') =>
      (await p.get(`/cuentas${query}`).expect(200)).body.data.cuentas.map(
        (c: { nombre: string }) => c.nombre,
      );

    const conCuenta = async () => {
      const p = await crearPersona(app, db);
      await db.query('DELETE FROM cuentas WHERE usuario_id = $1', [p.id]);
      await p.post('/cuentas', cuentaNueva()).expect(201);
      await p.post('/cuentas', cuentaNueva({ nombre: 'Efectivo' })).expect(201);
      return { p, id: await idDe(p, 'Banco Galicia') };
    };

    it('desaparece de los selectores y sigue en el filtro histórico', async () => {
      const { p, id } = await conCuenta();
      expect(await listar(p)).toEqual(['Banco Galicia', 'Efectivo']);

      await p.post(`/cuentas/${id}/archivar`).expect(200);

      expect(await listar(p)).toEqual(['Efectivo']);
      expect(await listar(p, '?estado=archivadas')).toEqual(['Banco Galicia']);
      expect(await listar(p, '?estado=todas')).toEqual([
        'Banco Galicia',
        'Efectivo',
      ]);
      const detalle = await p.get(`/cuentas/${id}`).expect(200);
      expect(detalle.body.data.archivadaEn).toEqual(expect.any(String));
    });

    it('conserva saldo e historial al archivar y al desarchivar', async () => {
      const { p, id } = await conCuenta();
      await egreso(p, id).expect(201);
      await p.post(`/cuentas/${id}/archivar`).expect(200);
      expect(await saldoDe(db, id)).toBe(900);
      await p.post(`/cuentas/${id}/desarchivar`).expect(200);
      expect(await listar(p)).toEqual(['Banco Galicia', 'Efectivo']);
      expect(await saldoDe(db, id)).toBe(900);
    });

    it('la caché del listado se invalida al archivar', async () => {
      const { p, id } = await conCuenta();
      expect(await listar(p)).toHaveLength(2);
      await p.post(`/cuentas/${id}/archivar`).expect(200);
      expect(await listar(p)).toHaveLength(1);
    });

    it('el nombre de una cuenta archivada sigue ocupado', async () => {
      const { p, id } = await conCuenta();
      await p.post(`/cuentas/${id}/archivar`).expect(200);
      await p
        .post('/cuentas', cuentaNueva({ nombre: 'banco galicia' }))
        .expect(400);
    });

    it('no se puede archivar la cuenta de otra persona', async () => {
      const { id } = await conCuenta();
      const otra = await crearPersona(app, db);
      await otra.post(`/cuentas/${id}/archivar`).expect(404);
      const [fila] = await db.query(
        'SELECT archivada_en FROM cuentas WHERE id = $1',
        [id],
      );
      expect(fila.archivada_en).toBeNull();
    });

    it('rechaza un estado de listado inválido', async () => {
      const { p } = await conCuenta();
      await p.get('/cuentas?estado=cualquiera').expect(400);
    });
  });

  describe('campos de la cuenta (color, ícono, tipo, número, moneda)', () => {
    it('guarda y devuelve color e ícono', async () => {
      const p = await crearPersona(app, db);
      await p
        .post('/cuentas', cuentaNueva({ color: '#2E7D32', icono: 'bank' }))
        .expect(201);
      const id = await idDe(p, 'Banco Galicia');
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data).toMatchObject({ color: '#2E7D32', icono: 'bank' });
      await p.put(`/cuentas/${id}`, { color: '#1565C0' }).expect(200);
      const otra = await p.get(`/cuentas/${id}`).expect(200);
      expect(otra.body.data.color).toBe('#1565C0');
    });

    it.each([
      'Efectivo',
      'Cuenta Bancaria',
      'Tarjeta de crédito',
      'Tarjeta de débito',
      'Billetera virtual',
    ])('acepta el tipo %s', async (tipo) => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva({ tipo })).expect(201);
    });

    it('rechaza el tipo viejo "Tarjetas"', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', cuentaNueva({ tipo: 'Tarjetas' })).expect(400);
    });

    it('la moneda debe ser un código ISO 4217 de tres letras', async () => {
      const p = await crearPersona(app, db);
      for (const moneda of ['ar', 'ARGS', 'a1s', 'ars'])
        await p.post('/cuentas', cuentaNueva({ moneda })).expect(400);
      await p.put(`/cuentas/${p.cuentaId}`, { moneda: 'XX' }).expect(400);
    });

    it('solo se guardan y devuelven los últimos 4 dígitos, enmascarados', async () => {
      const p = await crearPersona(app, db);
      await p
        .post('/cuentas', cuentaNueva({ nro_cuenta: '0110 5995 3045 6789' }))
        .expect(201);
      const id = await idDe(p, 'Banco Galicia');
      const [fila] = await db.query(
        'SELECT nro_cuenta FROM cuentas WHERE id = $1',
        [id],
      );
      expect(fila.nro_cuenta).toBe('6789');
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data.nroCuenta).toBe('6789');
      expect(body.data.nroCuentaEnmascarado).toBe('**** 6789');
      expect(JSON.stringify(body)).not.toContain('0110');
    });
  });

  describe('AC-01.7 tarjeta de crédito', () => {
    const tarjeta = (extra: object = {}) =>
      cuentaNueva({
        nombre: 'Visa',
        tipo: 'Tarjeta de crédito',
        saldo: -1200,
        limite_credito: 5000,
        ...extra,
      });

    it('deuda de 1.200 con límite 5.000: saldo -1.200 y disponible 3.800', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data).toMatchObject({
        saldo: -1200,
        limiteCredito: 5000,
        disponible: 3800,
      });
    });

    it('un gasto pagado con la tarjeta aumenta la deuda y baja el disponible', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      await egreso(p, id).expect(201);
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data).toMatchObject({ saldo: -1300, disponible: 3700 });
    });

    it('sin límite no hay disponible', async () => {
      const p = await crearPersona(app, db);
      await p
        .post('/cuentas', tarjeta({ limite_credito: undefined }))
        .expect(201);
      const id = await idDe(p, 'Visa');
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data.disponible).toBeNull();
    });

    it('el listado también trae el disponible', async () => {
      const p = await crearPersona(app, db);
      await db.query('DELETE FROM cuentas WHERE usuario_id = $1', [p.id]);
      await p.post('/cuentas', tarjeta()).expect(201);
      const { body } = await p.get('/cuentas').expect(200);
      expect(body.data.cuentas[0].disponible).toBe(3800);
    });

    it('el límite debe ser positivo y solo aplica a tarjetas de crédito', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta({ limite_credito: 0 })).expect(400);
      await p.post('/cuentas', tarjeta({ limite_credito: -5 })).expect(400);
      await p
        .post('/cuentas', cuentaNueva({ limite_credito: 5000 }))
        .expect(400);
      await p
        .post('/cuentas', tarjeta({ tipo: 'Tarjeta de débito' }))
        .expect(400);
    });

    it('se puede cambiar el límite al editar', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      await p.put(`/cuentas/${id}`, { limite_credito: 8000 }).expect(200);
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data.disponible).toBe(6800);
    });

    it('se puede quitar el límite con limite_credito null', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      await p.put(`/cuentas/${id}`, { limite_credito: null }).expect(200);
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data.limiteCredito).toBeNull();
      expect(body.data.disponible).toBeNull();
      expect(body.data.saldo).toBe(-1200);
    });

    it('al cambiar a un tipo sin crédito el límite se limpia', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      await p.put(`/cuentas/${id}`, { tipo: 'Tarjeta de débito' }).expect(200);
      const { body } = await p.get(`/cuentas/${id}`).expect(200);
      expect(body.data.tipo).toBe('Tarjeta de débito');
      expect(body.data.limiteCredito).toBeNull();
      expect(body.data.disponible).toBeNull();
    });

    it('cambiar de tipo enviando un límite nuevo sigue siendo 400', async () => {
      const p = await crearPersona(app, db);
      await p.post('/cuentas', tarjeta()).expect(201);
      const id = await idDe(p, 'Visa');
      await p
        .put(`/cuentas/${id}`, { tipo: 'Efectivo', limite_credito: 3000 })
        .expect(400);
    });
  });
});
