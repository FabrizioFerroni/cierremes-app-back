import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';

// FR-16 (issue #39), nivel integración: API + base temporal.
// Contrato (migración 019 de Andy): tabla ajustes_saldo y vista vw_movimientos_saldo.
// Supuestos de contrato de la API (Larry implementa):
//  - POST /ajustes { cuenta_id, importe, direccion, fecha, motivo, nota? } responde 201
//    con un mensaje de texto (como cuentas), no con el registro.
//  - PUT /ajustes/:id y DELETE /ajustes/:id responden con mensaje de texto.
//  - GET /movimientos/mensual devuelve resumen.ajustes (firmado), aparte de
//    ingresosPagados, egresosPagados y neto.
// Las pruebas por base (tabla y vista) ya pasan con la migración 019; las de API fallan
// hasta que Larry implemente los endpoints.

const RUTA = '/ajustes';
const MES = '2026-03';
const FECHA = '2026-03-10';
const MOTIVO = 'Corrección por arqueo';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

const ajuste = (p: Persona, extra: object = {}) =>
  p.post(RUTA, {
    cuenta_id: p.cuentaId,
    importe: 50,
    direccion: 'disminuir',
    fecha: FECHA,
    motivo: MOTIVO,
    ...extra,
  });

const movimiento = (p: Persona, tipo: 'Ingreso' | 'Egreso', importe: number) =>
  p.post('/movimientos', {
    tipo,
    estado: 1,
    fecha: FECHA,
    concepto: `${tipo} de prueba`,
    movimiento: importe,
    categoria_id: tipo === 'Ingreso' ? p.ingresoId : p.egresoId,
    cuenta_id: p.cuentaId,
  });

describe('Ajustes de saldo (FR-16, integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const ultimoAjuste = async (p: Persona) => {
    const [fila] = await db.query(
      'SELECT id, usuario_id, created_at FROM ajustes_saldo WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila as { id: string; usuario_id: string; created_at: Date };
  };

  // ---- Pruebas de API (fallan hasta la implementación de Larry) ----

  it('AC-16.1: un ajuste de −50 sobre saldo 500 deja 450', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p, { importe: 50, direccion: 'disminuir' }).expect(201);
    expect(await saldoDe(db, p.cuentaId)).toBe(450);
  });

  it('un ajuste de aumento de 25 sobre saldo 500 deja 525', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p, { importe: 25, direccion: 'aumentar' }).expect(201);
    expect(await saldoDe(db, p.cuentaId)).toBe(525);
  });

  it('AC-16.4: un ajuste sin motivo se rechaza y no cambia el saldo', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p, { motivo: undefined }).expect(400);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  it('AC-16.4: un motivo de solo espacios se rechaza', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p, { motivo: '   ' }).expect(400);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  it.each([[0], [-50]])(
    'un importe que no es positivo (%s) se rechaza',
    async (importe) => {
      const p = await crearPersona(app, db, 500);
      await ajuste(p, { importe }).expect(400);
      expect(await saldoDe(db, p.cuentaId)).toBe(500);
    },
  );

  it('AC-16.2: el ajuste no cambia ingresos, egresos ni neto del mes', async () => {
    const p = await crearPersona(app, db, 500);
    await movimiento(p, 'Ingreso', 300).expect(201);
    await movimiento(p, 'Egreso', 100).expect(201);
    const antes = (await p.get(`/movimientos/mensual?mes=${MES}`)).body.data
      .resumen;
    await ajuste(p, { importe: 50, direccion: 'disminuir' }).expect(201);
    const despues = (await p.get(`/movimientos/mensual?mes=${MES}`)).body.data
      .resumen;
    expect(despues.ingresosPagados).toBe(antes.ingresosPagados);
    expect(despues.egresosPagados).toBe(antes.egresosPagados);
    expect(despues.neto).toBe(antes.neto);
  });

  it('AC-16.3: el resumen muestra ajustes aparte y el saldo final concilia', async () => {
    const p = await crearPersona(app, db, 500);
    await movimiento(p, 'Ingreso', 300).expect(201);
    await movimiento(p, 'Egreso', 100).expect(201);
    await ajuste(p, { importe: 50, direccion: 'disminuir' }).expect(201);
    const r = (await p.get(`/movimientos/mensual?mes=${MES}`)).body.data
      .resumen;
    expect(r.ajustes).toBe(-50);
    expect(await saldoDe(db, p.cuentaId)).toBe(
      500 + r.ingresosPagados - r.egresosPagados + r.ajustes,
    );
  });

  it('edición responde con mensaje de texto, no con el registro', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p).expect(201);
    const { id } = await ultimoAjuste(p);
    const res = await p.put(`${RUTA}/${id}`, { motivo: 'Otro motivo' });
    expect(res.status).toBe(200);
    expect(typeof res.body.data ?? res.body.mensaje ?? res.text).toBe('string');
  });

  it('borrado revierte el saldo y responde con mensaje de texto', async () => {
    const p = await crearPersona(app, db, 500);
    await ajuste(p, { importe: 50, direccion: 'disminuir' }).expect(201);
    const { id } = await ultimoAjuste(p);
    const res = await p.delete(`${RUTA}/${id}`);
    expect(res.status).toBe(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  // ---- Pruebas de base (ya pasan con la migración 019) ----

  it('AC-16.5: el ajuste queda con usuario y fecha de auditoría', async () => {
    const p = await crearPersona(app, db, 500);
    await db.query(
      `INSERT INTO ajustes_saldo (usuario_id, cuenta_id, importe, direccion, fecha, motivo)
       VALUES ($1, $2, 50, 'disminuir', $3, $4)`,
      [p.id, p.cuentaId, FECHA, MOTIVO],
    );
    const fila = await ultimoAjuste(p);
    expect(fila.usuario_id).toBe(p.id);
    expect(fila.created_at).toBeInstanceOf(Date);
  });

  it('la vista de saldo muestra el ajuste con signo y tipo Ajuste', async () => {
    const p = await crearPersona(app, db, 500);
    await db.query(
      `INSERT INTO ajustes_saldo (usuario_id, cuenta_id, importe, direccion, fecha, motivo)
       VALUES ($1, $2, 50, 'disminuir', $3, $4)`,
      [p.id, p.cuentaId, FECHA, MOTIVO],
    );
    const [fila] = await db.query(
      `SELECT origen, tipo, importe_firmado FROM vw_movimientos_saldo
       WHERE cuenta_id = $1 AND origen = 'ajuste'`,
      [p.cuentaId],
    );
    expect(fila).toEqual({
      origen: 'ajuste',
      tipo: 'Ajuste',
      importe_firmado: '-50.00',
    });
    expect(await saldoDe(db, p.cuentaId)).toBe(450);
  });

  it('una cuenta de otro usuario no puede recibir un ajuste (FK por tenant)', async () => {
    const dueno = await crearPersona(app, db, 500);
    const otro = await crearPersona(app, db, 500);
    await expect(
      db.query(
        `INSERT INTO ajustes_saldo (usuario_id, cuenta_id, importe, direccion, fecha, motivo)
         VALUES ($1, $2, 50, 'disminuir', $3, $4)`,
        [otro.id, dueno.cuentaId, FECHA, MOTIVO],
      ),
    ).rejects.toThrow('violates foreign key constraint "fk_ajustes_cuenta"');
  });
});
