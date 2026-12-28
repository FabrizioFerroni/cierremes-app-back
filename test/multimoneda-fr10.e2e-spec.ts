import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona } from './support/app';

// FR-10 Multimoneda: API HTTP (e2e). AC-10.1 a AC-10.6.
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// Rutas nuevas: fallan con 404 hasta implementarlas.
//   POST   /tipos-cambio            { moneda_origen, moneda_destino, fecha, valor } -> 201 { data: mensaje }
//                                    (mismo par y fecha = actualiza el valor, una sola fila)
//   GET    /tipos-cambio?moneda_origen=&moneda_destino= -> 200 { data: { tiposCambio, meta: { total } } }
//   PUT    /tipos-cambio/:id       { valor } -> 200 { data: mensaje }; 404 si es ajeno
//   DELETE /tipos-cambio/:id       -> 200 { data: mensaje }; 404 si es ajeno
//   GET    /multimoneda/moneda-base-propuesta?pais=UY -> 200 { data: { monedaBase, origen: 'pais' | 'defecto' } }
//   GET    /consolidado?mes=YYYY-MM-01 -> 200 { data: { monedaBase, ingresos, egresos, saldo, pendientes } }
//   GET    /consolidado/movimientos?mes= -> 200 { data: { items: [{ id, tipo, moneda, importeOriginal,
//                                    tipoCambioAplicado, fechaTipoCambio, tipoCambioOrigen, importeBase,
//                                    estadoConversion }], meta: { total, monedaBase } } }
//   GET    /consolidado/transferencias?mes= -> 200 { data: { items: [{ transferenciaId, monedaOrigen,
//                                    importeOrigen, monedaDestino, importeDestino, valorBaseOrigen,
//                                    valorBaseDestino, diferenciaCambio, marca, estadoConversion }],
//                                    meta: { total, monedaBase } } }
// Rutas existentes con campos nuevos (opcionales):
//   POST /movimientos    + { moneda?, tipo_cambio?, usar_tipo_cambio_tabla? } (moneda debe ser la de la cuenta: CM020)
//   PUT  /movimientos/:id + { tipo_cambio? } -> recalcula solo ese movimiento (AC-10.2)
//   POST /transferencias + { importe_destino?, tipo_cambio_origen?, tipo_cambio_destino? }
// Cambiar la moneda base (AC-10.7) se simula en la base: el endpoint de perfil es FR-11, fuera de alcance.
// Estados: 1 = pagado (solo los pagados suman al consolidado).

const MES = '2026-06-01';
const FECHA = '2026-06-10';
const FECHA_TC = '2026-06-05';

type Persona = Awaited<ReturnType<typeof crearPersona>>;
type Fila = Record<string, unknown>;

describe('FR-10 Multimoneda (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const nuevaPersona = async () => {
    const p = await crearPersona(app, db);
    await db.query('SELECT crear_categorias_sistema($1::UUID)', [p.id]);
    return p;
  };

  const cuentaEn = async (p: Persona, moneda: string) => {
    const cuenta = await db.getRepository('CuentaEntity').save({
      nombre: `Cuenta ${moneda} ${randomUUID()}`,
      moneda,
      saldoInicial: 0,
      saldo: 0,
      usuario: { id: p.id },
    });
    return cuenta.id as string;
  };

  const gasto = (
    p: Persona,
    cuerpo: Record<string, unknown> & { cuenta_id: string; movimiento: number },
  ) =>
    p.post('/movimientos', {
      tipo: 'Egreso',
      estado: 1,
      fecha: FECHA,
      concepto: 'Gasto FR-10',
      categoria_id: p.egresoId,
      ...cuerpo,
    });

  /** Id del movimiento por concepto (el POST de movimientos no devuelve el id). */
  const idDe = async (p: Persona, concepto: string) => {
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 AND concepto = $2',
      [p.id, concepto],
    );
    return fila.id as string;
  };

  const consolidado = async (p: Persona, mes = MES) => {
    const res = await p.get(`/consolidado?mes=${mes}`);
    expect(res.status).toBe(200);
    return res.body.data as Fila;
  };

  const detalle = async (p: Persona, mes = MES) => {
    const res = await p.get(`/consolidado/movimientos?mes=${mes}`);
    expect(res.status).toBe(200);
    return res.body.data as { items: Fila[]; meta: Fila };
  };

  const filaDe = async (p: Persona, id: string) => {
    const { items } = await detalle(p);
    const fila = items.find((x) => x.id === id);
    expect(fila).toBeDefined();
    return fila as Fila;
  };

  const tipoCambio = (p: Persona, cuerpo: Record<string, unknown>) =>
    p.post('/tipos-cambio', cuerpo);

  describe('Moneda base propuesta (AC-10.5)', () => {
    it('sin país detectable propone ARS con origen defecto', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ monedaBase: 'ARS', origen: 'defecto' });
    });

    it('con un país conocido propone su moneda con origen pais', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta?pais=UY');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ monedaBase: 'UYU', origen: 'pais' });
    });

    it('un país desconocido cae en ARS', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta?pais=XX');
      expect(res.body.data).toEqual({ monedaBase: 'ARS', origen: 'defecto' });
    });

    it('un país con formato inválido responde 400', async () => {
      const p = await nuevaPersona();
      const res = await p.get(
        '/multimoneda/moneda-base-propuesta?pais=argentina',
      );
      expect(res.status).toBe(400);
    });

    it('la propuesta no cambia la moneda base guardada sin confirmación', async () => {
      const p = await nuevaPersona();
      const res = await p.get('/multimoneda/moneda-base-propuesta?pais=UY');
      expect(res.status).toBe(200);
      const [fila] = await db.query(
        'SELECT moneda_base FROM usuarios WHERE id = $1',
        [p.id],
      );
      expect(fila.moneda_base).toBe('ARS');
    });
  });

  describe('Tabla diaria de tipos de cambio', () => {
    it('guarda un tipo de cambio y responde el mensaje en data', async () => {
      const p = await nuevaPersona();
      const res = await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      expect(res.status).toBe(201);
      expect(res.body.data).toBe('Tipo de cambio guardado con éxito');
    });

    it('mismo par y fecha actualiza el valor: queda una sola fila', async () => {
      const p = await nuevaPersona();
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      const res = await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1050,
      });
      expect(res.status).toBe(201);
      const lista = await p.get(
        '/tipos-cambio?moneda_origen=USD&moneda_destino=ARS',
      );
      const items = lista.body.data.tiposCambio as Fila[];
      expect(items).toHaveLength(1);
      expect(Number(items[0].valor)).toBe(1050);
      expect(lista.body.data.meta.total).toBe(1);
    });

    it('rechaza monedas iguales, valor cero y moneda en minúsculas (400)', async () => {
      const p = await nuevaPersona();
      expect(
        (
          await tipoCambio(p, {
            moneda_origen: 'USD',
            moneda_destino: 'ARS',
            fecha: FECHA_TC,
            valor: 1000,
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await tipoCambio(p, {
            moneda_origen: 'ARS',
            moneda_destino: 'ARS',
            fecha: FECHA_TC,
            valor: 1,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await tipoCambio(p, {
            moneda_origen: 'USD',
            moneda_destino: 'ARS',
            fecha: FECHA_TC,
            valor: 0,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await tipoCambio(p, {
            moneda_origen: 'usd',
            moneda_destino: 'ARS',
            fecha: FECHA_TC,
            valor: 1,
          })
        ).status,
      ).toBe(400);
    });

    it('PUT cambia el valor y responde el mensaje en data; ajeno es 404', async () => {
      const p = await nuevaPersona();
      const otro = await nuevaPersona();
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      const lista = await p.get(
        '/tipos-cambio?moneda_origen=USD&moneda_destino=ARS',
      );
      const id = (lista.body.data.tiposCambio as Fila[])[0].id as string;

      const res = await p.put(`/tipos-cambio/${id}`, { valor: 1100 });
      expect(res.status).toBe(200);
      expect(res.body.data).toBe('Tipo de cambio actualizado con éxito');
      expect((await otro.put(`/tipos-cambio/${id}`, { valor: 1 })).status).toBe(
        404,
      );
    });

    it('DELETE borra el tipo de cambio; ajeno es 404', async () => {
      const p = await nuevaPersona();
      const otro = await nuevaPersona();
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      const lista = await p.get(
        '/tipos-cambio?moneda_origen=USD&moneda_destino=ARS',
      );
      const id = (lista.body.data.tiposCambio as Fila[])[0].id as string;

      expect((await otro.delete(`/tipos-cambio/${id}`)).status).toBe(404);
      const res = await p.delete(`/tipos-cambio/${id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toBe('Tipo de cambio eliminado con éxito');
      const despues = await p.get(
        '/tipos-cambio?moneda_origen=USD&moneda_destino=ARS',
      );
      expect(despues.body.data.tiposCambio).toHaveLength(0);
    });

    it('otro usuario no ve la tabla de este usuario', async () => {
      const p = await nuevaPersona();
      const otro = await nuevaPersona();
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      const res = await otro.get(
        '/tipos-cambio?moneda_origen=USD&moneda_destino=ARS',
      );
      expect(res.body.data.tiposCambio).toHaveLength(0);
    });
  });

  describe('Movimientos en moneda de cuenta y TC (AC-10.1, AC-10.2, AC-10.6)', () => {
    it('AC-10.1: 100 USD con TC 1,1 se muestran como 110 en la moneda base', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      const res = await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        concepto: 'USD con TC',
        tipo_cambio: 1.1,
      });
      expect(res.status).toBe(201);

      const total = await consolidado(p);
      expect(total.monedaBase).toBe('ARS');
      expect(total.egresos).toBe(110);

      const fila = await filaDe(p, await idDe(p, 'USD con TC'));
      expect(fila.moneda).toBe('USD');
      expect(fila.importeOriginal).toBe(100);
      expect(fila.tipoCambioAplicado).toBe(1.1);
      expect(fila.importeBase).toBe(110);
      expect(fila.estadoConversion).toBe('convertido');
      expect(fila.tipoCambioOrigen).toBe('manual');
    });

    it('AC-10.4: el detalle indica la moneda base y el TC aplicado', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        concepto: 'Detalle TC',
        tipo_cambio: 1.1,
      });
      const { meta } = await detalle(p);
      expect(meta.monedaBase).toBe('ARS');
      const fila = await filaDe(p, await idDe(p, 'Detalle TC'));
      expect(fila.tipoCambioAplicado).toBe(1.1);
      expect(fila.fechaTipoCambio).toBe(FECHA);
    });

    it('AC-10.6: un gasto en USD sin TC queda pendiente y no altera el total consolidado', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        concepto: 'Con TC',
        tipo_cambio: 1.1,
      });
      const antes = await consolidado(p);
      const res = await gasto(p, {
        cuenta_id: usd,
        movimiento: 50,
        concepto: 'Sin TC',
      });
      expect(res.status).toBe(201);

      const despues = await consolidado(p);
      expect(despues.egresos).toBe(antes.egresos);
      expect(despues.pendientes).toBe(1);
      const fila = await filaDe(p, await idDe(p, 'Sin TC'));
      expect(fila.estadoConversion).toBe('pendiente');
      expect(fila.importeBase).toBeNull();
    });

    it('AC-10.2: cambiar el TC de un movimiento solo recalcula ese movimiento', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        concepto: 'Cambiar TC',
        tipo_cambio: 1.1,
      });
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 40,
        concepto: 'Histórico',
        tipo_cambio: 1.2,
      });
      const id = await idDe(p, 'Cambiar TC');
      const otroId = await idDe(p, 'Histórico');

      const res = await p.put(`/movimientos/${id}`, { tipo_cambio: 1.5 });
      expect(res.status).toBe(200);

      expect((await filaDe(p, id)).importeBase).toBe(150);
      expect((await filaDe(p, otroId)).importeBase).toBe(48);
      expect((await consolidado(p)).egresos).toBe(198);
      expect((await filaDe(p, id)).importeOriginal).toBe(100);
    });

    it('usar la tabla diaria copia el TC al movimiento con origen tabla', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      const res = await gasto(p, {
        cuenta_id: usd,
        movimiento: 10,
        concepto: 'Desde tabla',
        usar_tipo_cambio_tabla: true,
      });
      expect(res.status).toBe(201);
      const fila = await filaDe(p, await idDe(p, 'Desde tabla'));
      expect(fila.tipoCambioOrigen).toBe('tabla');
      expect(fila.tipoCambioAplicado).toBe(1000);
      expect(fila.fechaTipoCambio).toBe(FECHA_TC);
      expect(fila.importeBase).toBe(10000);
    });

    it('cambiar la tabla después no reescribe un movimiento ya convertido', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 10,
        concepto: 'Congelado',
        usar_tipo_cambio_tabla: true,
      });
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1100,
      });
      const fila = await filaDe(p, await idDe(p, 'Congelado'));
      expect(fila.tipoCambioAplicado).toBe(1000);
      expect(fila.importeBase).toBe(10000);
    });

    it('usar la tabla sin fila anterior o igual a la del movimiento responde 400', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'ARS',
        fecha: FECHA_TC,
        valor: 1000,
      });
      expect(
        (
          await gasto(p, {
            cuenta_id: usd,
            movimiento: 10,
            usar_tipo_cambio_tabla: true,
          })
        ).status,
      ).toBe(201);
      const res = await gasto(p, {
        cuenta_id: usd,
        movimiento: 10,
        fecha: '2026-06-01',
        usar_tipo_cambio_tabla: true,
      });
      expect(res.status).toBe(400);
    });

    it('CM020: una moneda distinta de la de la cuenta responde 400', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      expect(
        (
          await gasto(p, {
            cuenta_id: usd,
            movimiento: 100,
            moneda: 'USD',
            tipo_cambio: 1.1,
          })
        ).status,
      ).toBe(201);
      const res = await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        moneda: 'EUR',
        tipo_cambio: 1.1,
      });
      expect(res.status).toBe(400);
    });

    it('CM021: un TC sobre un movimiento en la moneda base responde 400', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      expect(
        (await gasto(p, { cuenta_id: usd, movimiento: 100, tipo_cambio: 1.1 }))
          .status,
      ).toBe(201);
      const res = await gasto(p, {
        cuenta_id: p.cuentaId,
        movimiento: 100,
        tipo_cambio: 1.1,
      });
      expect(res.status).toBe(400);
    });

    it('un TC menor o igual a cero responde 400', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      expect(
        (await gasto(p, { cuenta_id: usd, movimiento: 100, tipo_cambio: 1.1 }))
          .status,
      ).toBe(201);
      expect(
        (await gasto(p, { cuenta_id: usd, movimiento: 100, tipo_cambio: 0 }))
          .status,
      ).toBe(400);
      expect(
        (await gasto(p, { cuenta_id: usd, movimiento: 100, tipo_cambio: -1 }))
          .status,
      ).toBe(400);
    });

    it('el detalle solo muestra movimientos del propio usuario', async () => {
      const p = await nuevaPersona();
      const otro = await nuevaPersona();
      const usdOtro = await cuentaEn(otro, 'USD');
      await gasto(otro, {
        cuenta_id: usdOtro,
        movimiento: 100,
        concepto: 'Ajeno',
        tipo_cambio: 1.1,
      });
      const { items, meta } = await detalle(p);
      expect(items).toHaveLength(0);
      expect(meta.total).toBe(0);
    });
  });

  describe('Cambio de moneda base (AC-10.7)', () => {
    it('cambiar la base no toca los importes originales; solo cambia la consolidación', async () => {
      const p = await nuevaPersona();
      const usd = await cuentaEn(p, 'USD');
      await gasto(p, {
        cuenta_id: usd,
        movimiento: 100,
        concepto: 'Base',
        tipo_cambio: 1.5,
      });
      expect((await consolidado(p)).egresos).toBe(150);

      await db.query(`UPDATE usuarios SET moneda_base = 'EUR' WHERE id = $1`, [
        p.id,
      ]);
      const enEur = await consolidado(p);
      expect(enEur.monedaBase).toBe('EUR');
      expect(enEur.egresos).toBe(0);
      expect(enEur.pendientes).toBe(1);
      expect((await filaDe(p, await idDe(p, 'Base'))).importeOriginal).toBe(
        100,
      );

      await tipoCambio(p, {
        moneda_origen: 'USD',
        moneda_destino: 'EUR',
        fecha: FECHA,
        valor: 0.9,
      });
      expect((await consolidado(p)).egresos).toBe(90);

      await db.query(`UPDATE usuarios SET moneda_base = 'ARS' WHERE id = $1`, [
        p.id,
      ]);
      expect((await consolidado(p)).egresos).toBe(150);
    });
  });

  describe('Transferencias entre monedas (AC-10.3)', () => {
    const transferir = (
      p: Persona,
      origen: string,
      destino: string,
      cuerpo: Record<string, unknown>,
    ) =>
      p.post('/transferencias', {
        cuenta_origen_id: origen,
        cuenta_destino_id: destino,
        importe: 100,
        fecha: FECHA,
        estado: 1,
        ...cuerpo,
      });

    it('EUR 100 a USD 108 no genera ingreso ni egreso y muestra la diferencia de cambio', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p, 'EUR');
      const usd = await cuentaEn(p, 'USD');
      const res = await transferir(p, eur, usd, {
        importe_destino: 108,
        tipo_cambio_origen: 1100,
        tipo_cambio_destino: 1000,
      });
      expect(res.status).toBe(201);

      const total = await consolidado(p);
      expect(total.ingresos).toBe(0);
      expect(total.egresos).toBe(0);

      const lista = await p.get(`/consolidado/transferencias?mes=${MES}`);
      const items = lista.body.data.items as Fila[];
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        monedaOrigen: 'EUR',
        importeOrigen: 100,
        monedaDestino: 'USD',
        importeDestino: 108,
        valorBaseOrigen: 110000,
        valorBaseDestino: 108000,
        diferenciaCambio: 2000,
        marca: 'diferencia_cambio',
        estadoConversion: 'convertido',
      });
    });

    it('los saldos quedan en la moneda de cada cuenta', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p, 'EUR');
      const usd = await cuentaEn(p, 'USD');
      await transferir(p, eur, usd, {
        importe_destino: 108,
        tipo_cambio_origen: 1100,
        tipo_cambio_destino: 1000,
      });
      const saldos = await db.query(
        'SELECT id, saldo FROM cuentas WHERE id = ANY($1::uuid[])',
        [[eur, usd]],
      );
      const saldo = (id: string) =>
        Number(saldos.find((c: Fila) => c.id === id).saldo);
      expect(saldo(eur)).toBe(-100);
      expect(saldo(usd)).toBe(108);
    });

    it('monedas distintas sin importe_destino responden 400', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p, 'EUR');
      const usd = await cuentaEn(p, 'USD');
      expect(
        (
          await transferir(p, eur, usd, {
            importe_destino: 108,
            tipo_cambio_origen: 1100,
            tipo_cambio_destino: 1000,
          })
        ).status,
      ).toBe(201);
      const res = await transferir(p, eur, usd, {
        tipo_cambio_origen: 1100,
        tipo_cambio_destino: 1000,
      });
      expect(res.status).toBe(400);
    });

    it('misma moneda con importes distintos responde 400 (CM011)', async () => {
      const p = await nuevaPersona();
      const uno = await cuentaEn(p, 'USD');
      const otro = await cuentaEn(p, 'USD');
      expect(
        (await transferir(p, uno, otro, { importe_destino: 100 })).status,
      ).toBe(201);
      const res = await transferir(p, uno, otro, { importe_destino: 90 });
      expect(res.status).toBe(400);
    });

    it('una transferencia sin TC queda pendiente y sin diferencia de cambio', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p, 'EUR');
      const usd = await cuentaEn(p, 'USD');
      await transferir(p, eur, usd, {
        importe_destino: 108,
        tipo_cambio_origen: 1100,
      });
      const lista = await p.get(`/consolidado/transferencias?mes=${MES}`);
      const [item] = lista.body.data.items as Fila[];
      expect(item.diferenciaCambio).toBeNull();
      expect(item.estadoConversion).toBe('pendiente');
    });

    it('al borrar la transferencia desaparece de la lista de diferencias', async () => {
      const p = await nuevaPersona();
      const eur = await cuentaEn(p, 'EUR');
      const usd = await cuentaEn(p, 'USD');
      await transferir(p, eur, usd, {
        importe_destino: 108,
        tipo_cambio_origen: 1100,
        tipo_cambio_destino: 1000,
      });
      const [fila] = await db.query(
        'SELECT transferencia_id AS id FROM movimientos WHERE usuario_id = $1 AND transferencia_id IS NOT NULL LIMIT 1',
        [p.id],
      );
      expect((await p.delete(`/transferencias/${fila.id}`)).status).toBe(200);
      const lista = await p.get(`/consolidado/transferencias?mes=${MES}`);
      expect(lista.body.data.items).toHaveLength(0);
    });
  });
});
