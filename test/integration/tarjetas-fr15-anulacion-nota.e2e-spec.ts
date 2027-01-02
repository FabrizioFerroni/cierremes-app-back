import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona } from '../support/app';

// FR-15.5 (issue #75, sub-issue de #41): anulación de compra de tarjeta con
// nota de crédito por cuota pagada. TDD: estos tests deben fallar hasta que
// exista la implementación (migración 025 y el nuevo flujo de anulación).
//
// Reglas (de Sam Altman, AC-15.8.1 a AC-15.8.8):
//  - Compra activa sin cuotas pagadas: 200, compra 'anulada', cuotas
//    pendientes 'anulada', sin nota de crédito, sin borrar filas.
//  - Con al menos una cuota pagada: 409 en la MISMA llamada, con transacción
//    atómica: compra 'anulada', pendientes 'anulada', pagadas intactas y una
//    nota de crédito por la suma de las pagadas (2 decimales), en la moneda de
//    la compra, con fecha de anulación y referencia a compra y cuota de origen.
//  - Compra ya anulada: 409, no modifica nada, no duplica la nota.
//  - Redondeo: ARS 100,00 en 3 cuotas = 33,33 / 33,33 / 33,34.
//  - Resumen cerrado: el resumen no se reescribe; la nota solo refleja lo pagado.
//  - USD (1 cuota): pagada -> 409 y nota en USD por el importe original;
//    pendiente -> 200 sin nota.
//  - Validaciones: tarjeta o compra inexistente o de otro usuario -> 404;
//    cuenta que no es tarjeta -> 400. Sin efectos colaterales.
//  - Inmutabilidad: cero DELETE físico; el conteo de filas de compra y cuotas
//    no baja antes ni después.
//
// Modelo (de Andy Jassy): tabla notas_credito_tarjeta (UNIQUE compra_id),
// movimiento de Ingreso obligatorio (movimiento_id) y
// compras_tarjeta.nota_credito_movimiento_id. Ver database/025_fr15_notas_credito.sql.
// Decisiones de esta fase: anulación lógica (no DELETE); 409 en la misma
// respuesta que la nota.
const TIPO_TARJETA = 'Tarjeta de crédito';

describe('Tarjetas FR-15.5: anulación con nota de crédito por cuota pagada', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  async function crearTarjeta(usuarioId: string, nombre: string) {
    const cuenta = await crearCuenta(db, usuarioId, 0);
    await db.query(
      'UPDATE cuentas SET tipo = $1, nombre = $2, limite_credito = $3 WHERE id = $4',
      [TIPO_TARJETA, nombre, 50000, cuenta.id],
    );
    return cuenta.id as string;
  }

  async function comprar(
    p: { post: (url: string, body?: object) => any; egresoId: string },
    tarjetaId: string,
    datos: {
      comercio: string;
      total: number;
      cuotas: number;
      moneda?: 'ARS' | 'USD';
      fecha?: string;
    },
  ) {
    await p
      .post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: datos.comercio,
        fecha: datos.fecha ?? '2026-12-10',
        categoria_id: p.egresoId,
        moneda: datos.moneda ?? 'ARS',
        total: datos.total,
        cantidad_cuotas: datos.cuotas,
      })
      .expect(201);
    const filas: { id: string }[] = await db.query(
      `SELECT id FROM compras_tarjeta
        WHERE tarjeta_id = $1 AND comercio = $2`,
      [tarjetaId, datos.comercio],
    );
    return filas[0].id;
  }

  async function pagarCuota(compraId: string, numero: number) {
    await db.query(
      `UPDATE cuotas_tarjeta SET estado = 'pagada', pagada_en = now()
        WHERE compra_id = $1 AND numero = $2`,
      [compraId, numero],
    );
  }

  async function estadoCompra(compraId: string) {
    const filas: {
      estado: string;
      anulada_en: Date | null;
      nota_credito_movimiento_id: string | null;
      moneda: string;
    }[] = await db.query(
      `SELECT estado, anulada_en, nota_credito_movimiento_id, moneda
         FROM compras_tarjeta WHERE id = $1`,
      [compraId],
    );
    return filas[0];
  }

  async function cuotas(compraId: string) {
    return (await db.query(
      `SELECT numero, importe, estado, pagada_en, anulada_en, movimiento_id
         FROM cuotas_tarjeta WHERE compra_id = $1 ORDER BY numero`,
      [compraId],
    )) as {
      numero: number;
      importe: string;
      estado: string;
      pagada_en: Date | null;
      anulada_en: Date | null;
      movimiento_id: string;
    }[];
  }

  async function notasDe(compraId: string) {
    return (await db.query(
      `SELECT id, usuario_id, tarjeta_id, compra_id, movimiento_id, moneda,
              monto, TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha
         FROM notas_credito_tarjeta WHERE compra_id = $1`,
      [compraId],
    )) as {
      id: string;
      usuario_id: string;
      tarjeta_id: string;
      compra_id: string;
      movimiento_id: string;
      moneda: string;
      monto: string;
      fecha: string;
    }[];
  }

  async function conteoFilas() {
    const [compras, cuotasTotal] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS n FROM compras_tarjeta'),
      db.query('SELECT COUNT(*)::int AS n FROM cuotas_tarjeta'),
    ]);
    return {
      compras: compras[0].n as number,
      cuotas: cuotasTotal[0].n as number,
    };
  }

  async function cargarResumenCerrado(
    usuarioId: string,
    tarjetaId: string,
    consumoArs: number,
  ) {
    const filas: { id: string }[] = await db.query(
      `INSERT INTO resumenes_tarjeta
         (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento,
          estado, consumos_ars, saldo_cierre_ars)
       VALUES ($1, $2, '2026-12-01', '2026-12-20', '2027-01-10',
               'cerrado', $3, $3)
       RETURNING id`,
      [usuarioId, tarjetaId, consumoArs],
    );
    return filas[0].id;
  }

  async function fotoResumen(resumenId: string) {
    const filas = await db.query(
      `SELECT estado, consumos_ars, consumos_usd, saldo_anterior,
              saldo_cierre_ars, fecha_cierre, fecha_vencimiento
         FROM resumenes_tarjeta WHERE id = $1`,
      [resumenId],
    );
    return JSON.stringify(filas[0]);
  }

  describe('AC-15.8.1: compra activa sin cuotas pagadas', () => {
    it('responde 200, anula la compra y sus cuotas pendientes sin crear nota ni borrar filas', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 sin pagadas');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 tres cuotas',
        total: 900,
        cuotas: 3,
      });
      const filasAntes = await conteoFilas();

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(200);

      const compra = await estadoCompra(compraId);
      expect(compra.estado).toBe('anulada');
      expect(compra.anulada_en).not.toBeNull();
      expect(compra.nota_credito_movimiento_id).toBeNull();

      const filas = await cuotas(compraId);
      expect(filas).toHaveLength(3);
      for (const c of filas) {
        expect(c.estado).toBe('anulada');
        expect(c.anulada_en).not.toBeNull();
      }
      expect(await notasDe(compraId)).toHaveLength(0);
      expect(await conteoFilas()).toEqual(filasAntes);
    });
  });

  describe('AC-15.8.2: compra con al menos una cuota pagada', () => {
    it('responde 409 en la misma llamada y deja compra anulada, pendientes anuladas, pagadas intactas y una nota', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 con pagada');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 con una pagada',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      const pagadasAntes = (await cuotas(compraId))
        .filter((c) => c.estado === 'pagada')
        .map((c) => ({ numero: c.numero, pagada_en: c.pagada_en }));

      const res = await p.post(
        `/tarjetas/${tarjetaId}/compras/${compraId}/anular`,
      );
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toMatch(/nota de crédito/i);

      const compra = await estadoCompra(compraId);
      expect(compra.estado).toBe('anulada');
      expect(compra.anulada_en).not.toBeNull();

      const filas = await cuotas(compraId);
      const pagadas = filas.filter((c) => c.estado === 'pagada');
      expect(
        pagadas.map((c) => ({ numero: c.numero, pagada_en: c.pagada_en })),
      ).toEqual(pagadasAntes);
      expect(filas.filter((c) => c.estado === 'anulada')).toHaveLength(2);
      expect(filas.filter((c) => c.estado === 'pendiente')).toHaveLength(0);

      const notas = await notasDe(compraId);
      expect(notas).toHaveLength(1);
      const nota = notas[0];
      expect(Number(nota.monto)).toBe(300);
      expect(nota.moneda).toBe('ARS');
      expect(nota.usuario_id).toBe(p.id);
      expect(nota.tarjeta_id).toBe(tarjetaId);
      expect(compra.nota_credito_movimiento_id).toBe(nota.movimiento_id);
    });

    it('la nota es un Ingreso pagado en la tarjeta, por el monto, moneda y fecha de la nota', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 movimiento nota');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 movimiento',
        total: 600,
        cuotas: 2,
      });
      await pagarCuota(compraId, 1);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      const [nota] = await notasDe(compraId);
      const movimientos: {
        cuenta_id: string;
        tipo: string;
        importe: string;
        moneda: string;
        estado: number;
        deleted_at: Date | null;
        fecha: string;
      }[] = await db.query(
        `SELECT cuenta_id, tipo, importe, moneda, estado, deleted_at,
                TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha
           FROM movimientos WHERE id = $1`,
        [nota.movimiento_id],
      );
      expect(movimientos).toHaveLength(1);
      const mov = movimientos[0];
      expect(mov.cuenta_id).toBe(tarjetaId);
      expect(mov.tipo).toBe('Ingreso');
      expect(Number(mov.importe)).toBe(Number(nota.monto));
      expect(mov.moneda).toBe(nota.moneda);
      expect(mov.estado).toBe(1);
      expect(mov.deleted_at).toBeNull();
      expect(mov.fecha).toBe(nota.fecha);
    });

    it('con dos cuotas pagadas la nota suma ambas y la fecha es la de anulación', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 dos pagadas');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 dos pagadas',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      await pagarCuota(compraId, 2);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      const [nota] = await notasDe(compraId);
      expect(Number(nota.monto)).toBe(600);
      const compra: { anulada_en: Date } = (
        await db.query('SELECT anulada_en FROM compras_tarjeta WHERE id = $1', [
          compraId,
        ])
      )[0];
      const [{ hoy }]: { hoy: string }[] = await db.query(
        `SELECT TO_CHAR(($1::timestamptz)::date, 'YYYY-MM-DD') AS hoy`,
        [compra.anulada_en],
      );
      expect(nota.fecha).toBe(hoy);
    });
  });

  describe('AC-15.8.3: compra ya anulada', () => {
    it('sin cuotas pagadas: responde 409 y no modifica nada', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 ya anulada');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 ya anulada',
        total: 500,
        cuotas: 1,
      });
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(200);
      const antes = {
        compra: await estadoCompra(compraId),
        cuotas: await cuotas(compraId),
        filas: await conteoFilas(),
      };

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      expect(await estadoCompra(compraId)).toEqual(antes.compra);
      expect(await cuotas(compraId)).toEqual(antes.cuotas);
      expect(await conteoFilas()).toEqual(antes.filas);
      expect(await notasDe(compraId)).toHaveLength(0);
    });

    it('con cuota pagada: segunda anulación responde 409 y no duplica la nota', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 ya anulada con nota');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 ya anulada con nota',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);
      const antes = {
        compra: await estadoCompra(compraId),
        cuotas: await cuotas(compraId),
        notas: await notasDe(compraId),
      };

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      expect(await estadoCompra(compraId)).toEqual(antes.compra);
      expect(await cuotas(compraId)).toEqual(antes.cuotas);
      expect(await notasDe(compraId)).toEqual(antes.notas);
      expect(await notasDe(compraId)).toHaveLength(1);
    });
  });

  describe('AC-15.8.4: redondeo a 2 decimales', () => {
    it('ARS 100,00 en 3 cuotas se reparte 33,33 / 33,33 / 33,34', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 redondeo');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 redondeo',
        total: 100,
        cuotas: 3,
      });
      const importes = (await cuotas(compraId)).map((c) => Number(c.importe));
      expect(importes).toEqual([33.33, 33.33, 33.34]);
    });

    it('pagar las dos primeras cuotas deja una nota de 66,66 exacto', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 redondeo nota');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 redondeo nota',
        total: 100,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      await pagarCuota(compraId, 2);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      const [nota] = await notasDe(compraId);
      expect(nota.monto).toBe('66.66');
    });

    it('pagar solo la última cuota deja una nota de 33,34', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 redondeo ultima');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 redondeo ultima',
        total: 100,
        cuotas: 3,
      });
      await pagarCuota(compraId, 3);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      const [nota] = await notasDe(compraId);
      expect(nota.monto).toBe('33.34');
    });
  });

  describe('AC-15.8.5: cuotas en resumen cerrado', () => {
    it('el resumen no se reescribe y la nota solo refleja lo pagado', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 resumen cerrado');
      const resumenId = await cargarResumenCerrado(p.id, tarjetaId, 900);
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 resumen cerrado',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      const resumenAntes = await fotoResumen(resumenId);

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      expect(await fotoResumen(resumenId)).toBe(resumenAntes);
      const [nota] = await notasDe(compraId);
      expect(Number(nota.monto)).toBe(300);
      expect(nota.monto).not.toBe('900.00');
    });
  });

  describe('AC-15.8.6: compra en USD (1 cuota)', () => {
    it('pagada: 409 y nota en USD por el importe original', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 USD pagada');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 USD pagada',
        total: 100,
        cuotas: 1,
        moneda: 'USD',
      });
      await pagarCuota(compraId, 1);

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);

      const [nota] = await notasDe(compraId);
      expect(nota.moneda).toBe('USD');
      expect(nota.monto).toBe('100.00');
      expect((await estadoCompra(compraId)).moneda).toBe('USD');
    });

    it('pendiente: 200 y sin nota', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 USD pendiente');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 USD pendiente',
        total: 100,
        cuotas: 1,
        moneda: 'USD',
      });

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(200);

      expect((await estadoCompra(compraId)).estado).toBe('anulada');
      expect(await notasDe(compraId)).toHaveLength(0);
    });
  });

  describe('AC-15.8.7: validaciones sin efectos colaterales', () => {
    it('tarjeta inexistente responde 404', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 tarjeta existente');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 tarjeta inexistente',
        total: 200,
        cuotas: 1,
      });
      const antes = await conteoFilas();

      await p
        .post(`/tarjetas/${randomUUID()}/compras/${compraId}/anular`)
        .expect(404);

      expect((await estadoCompra(compraId)).estado).toBe('activa');
      expect(await conteoFilas()).toEqual(antes);
    });

    it('compra inexistente responde 404', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 compra inexistente');
      const antes = await conteoFilas();

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${randomUUID()}/anular`)
        .expect(404);

      expect(await conteoFilas()).toEqual(antes);
    });

    it('tarjeta o compra de otro usuario responde 404 y no modifica la compra ajena', async () => {
      const dueno = await crearPersona(app, db, 0);
      const intruso = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(dueno.id, 'FR15.5 ajena');
      const compraId = await comprar(dueno, tarjetaId, {
        comercio: 'FR15.5 ajena',
        total: 300,
        cuotas: 1,
      });
      await pagarCuota(compraId, 1);
      const antes = await conteoFilas();

      await intruso
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(404);

      expect((await estadoCompra(compraId)).estado).toBe('activa');
      expect(await notasDe(compraId)).toHaveLength(0);
      expect(await conteoFilas()).toEqual(antes);
    });

    it('cuenta que no es tarjeta responde 400', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 tarjeta real');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 cuenta bancaria',
        total: 200,
        cuotas: 1,
      });
      await pagarCuota(compraId, 1);

      await p
        .post(`/tarjetas/${p.cuentaId}/compras/${compraId}/anular`)
        .expect(400);

      expect((await estadoCompra(compraId)).estado).toBe('activa');
      expect(await notasDe(compraId)).toHaveLength(0);
    });
  });

  describe('AC-15.8.8: inmutabilidad, sin DELETE físico', () => {
    it('el conteo de compras y cuotas no baja antes ni después de anular, con o sin nota', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 inmutable');
      const compraA = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 inmutable A',
        total: 900,
        cuotas: 3,
      });
      const compraB = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 inmutable B',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraA, 1);
      const antes = await conteoFilas();

      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraA}/anular`)
        .expect(409);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraB}/anular`)
        .expect(200);

      const despues = await conteoFilas();
      expect(despues.compras).toBeGreaterThanOrEqual(antes.compras);
      expect(despues.cuotas).toBeGreaterThanOrEqual(antes.cuotas);
      expect(despues).toEqual(antes);
    });

    it('una vez anulada con nota, la compra, sus cuotas y la nota no se pueden borrar ni modificar', async () => {
      const p = await crearPersona(app, db, 0);
      const tarjetaId = await crearTarjeta(p.id, 'FR15.5 protegida');
      const compraId = await comprar(p, tarjetaId, {
        comercio: 'FR15.5 protegida',
        total: 900,
        cuotas: 3,
      });
      await pagarCuota(compraId, 1);
      await p
        .post(`/tarjetas/${tarjetaId}/compras/${compraId}/anular`)
        .expect(409);
      const [nota] = await notasDe(compraId);

      await expect(
        db.query('DELETE FROM cuotas_tarjeta WHERE compra_id = $1', [compraId]),
      ).rejects.toThrow(/CM028|borrado físico|cuota pagada/i);
      await expect(
        db.query('DELETE FROM compras_tarjeta WHERE id = $1', [compraId]),
      ).rejects.toThrow(/CM028|borrado físico|cuota pagada/i);
      await expect(
        db.query('DELETE FROM notas_credito_tarjeta WHERE id = $1', [nota.id]),
      ).rejects.toThrow(/CM028|borrado físico|cuota pagada/i);
      await expect(
        db.query(
          `UPDATE cuotas_tarjeta SET importe = importe + 1 WHERE compra_id = $1`,
          [compraId],
        ),
      ).rejects.toThrow(/CM028|nota de crédito/i);
      await expect(
        db.query(
          `UPDATE notas_credito_tarjeta SET monto = monto + 1 WHERE id = $1`,
          [nota.id],
        ),
      ).rejects.toThrow(/CM028|no se modifica/i);
    });
  });
});
