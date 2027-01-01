import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { ArchivoConciliacionService } from '../../src/api/tarjetas/conciliacion/service/archivo-conciliacion.service';
import { crearApp, crearCuenta, crearPersona } from '../support/app';
import {
  borrarDirectorioArchivos,
  crearDirectorioArchivos,
} from '../support/archivos-conciliacion';

type Persona = Awaited<ReturnType<typeof crearPersona>>;

// FR-15.4 (issue #74, sub-issue de #41): conciliación del resumen con un archivo (PDF, CSV o XLSX).
// TDD: estos tests se escriben antes de la implementación (Larry implementa).
//
// Contrato propuesto (decisiones de este PR, a confirmar):
//  - POST /tarjetas/:tarjetaId/resumenes/:resumenId/conciliacion, multipart/form-data, campo "archivo".
//  - 201: data.id = id de la conciliación; data.diferencias = [] o una por problema (AC-15.13).
//      tipos: faltante_en_sistema | faltante_en_resumen | monto_distinto | fecha_distinta.
//  - 400: tipo no permitido (por contenido), extensión que no coincide, archivo vacío o corrupto.
//  - 413: archivo mayor a 5 MiB.
//  - 404: tarjeta o resumen inexistente, de otra tarjeta o de otro usuario (no crea nada).
//  - 409: el resumen ya fue conciliado; el mensaje incluye el id de la conciliación existente
//         y no se crea otra (se rechaza, no se reemplaza).
//  - Contra qué se concilia: consumos ARS de 1 cuota, cuotas (comercio "<comercio> n/N") y
//    suscripciones del período del resumen (fecha entre el cierre anterior y el cierre del período).
//  - Retención: el archivo queda en disco 24 h; la tabla conciliaciones_resumen no guarda contenido
//    (sin columna bytea) y, tras la purga, archivo_ruta queda NULL.
//
// Seed: los resúmenes se insertan por SQL porque POST /tarjetas/:id/resumenes (#73) aún no está
// implementado en esta rama. Las compras se crean por API.
const TIPO_TARJETA = 'Tarjeta de crédito';
const LIMITE = 5 * 1024 * 1024;
let FIXTURES: string;
const csv = (nombre: string) => readFileSync(join(FIXTURES, nombre));

describe('Tarjetas FR-15.4: conciliación del resumen con archivo', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => {
    ({ app, db } = await crearApp());
    FIXTURES = await crearDirectorioArchivos();
  });
  afterAll(async () => {
    borrarDirectorioArchivos(FIXTURES);
    await app.close();
  });

  async function crearTarjeta(p: Persona, nombre: string) {
    await db.query(
      `UPDATE cuentas SET tipo = $1, nombre = $2, limite_credito = NULL WHERE id = $3`,
      [TIPO_TARJETA, nombre, p.cuentaId],
    );
    return p.cuentaId;
  }

  async function cargarCalendario(usuarioId: string, tarjetaId: string) {
    await db.query(
      `INSERT INTO tarjetas_calendario (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento)
       VALUES ($1, $2, '2027-01-01', '2027-01-20', '2027-02-10')`,
      [usuarioId, tarjetaId],
    );
  }

  async function sembrarResumen(usuarioId: string, tarjetaId: string) {
    const [{ id }] = await db.query(
      `INSERT INTO resumenes_tarjeta (usuario_id, tarjeta_id, periodo, fecha_cierre, fecha_vencimiento, estado, consumos_ars, saldo_cierre_ars)
       VALUES ($1, $2, '2027-01-01', '2027-01-20', '2027-02-10', 'cerrado', 0, 0)
       RETURNING id`,
      [usuarioId, tarjetaId],
    );
    return id as string;
  }

  /** Tarjeta con calendario, resumen 2027-01 y las compras indicadas (ARS, 1 cuota salvo indicación). */
  async function escenario(
    compras: {
      comercio: string;
      fecha: string;
      total: number;
      cuotas?: number;
    }[] = [],
  ) {
    const p = await crearPersona(app, db, 0);
    const tarjetaId = await crearTarjeta(
      p,
      `FR15 conciliación ${p.id.slice(0, 6)}`,
    );
    await cargarCalendario(p.id, tarjetaId);
    for (const c of compras) {
      const res = await p.post(`/tarjetas/${tarjetaId}/compras`, {
        comercio: c.comercio,
        fecha: c.fecha,
        categoria_id: p.egresoId,
        moneda: 'ARS',
        total: c.total,
        cantidad_cuotas: c.cuotas ?? 1,
      });
      expect(res.status).toBe(201);
    }
    const resumenId = await sembrarResumen(p.id, tarjetaId);
    return { p, tarjetaId, resumenId };
  }

  /** Sube el archivo con multipart, autenticado como la persona indicada. */
  function subir(
    p: { id: string; email: string },
    url: string,
    archivo: Buffer,
    nombre: string,
  ) {
    const token = new JwtService().sign(
      { id: p.id, email: p.email },
      { secret: process.env.SECRET_JWT, expiresIn: '5m' },
    );
    return request(app.getHttpServer())
      .post(url)
      .set('Authorization', `Bearer ${token}`)
      .attach('archivo', archivo, {
        filename: nombre,
        contentType: 'application/octet-stream',
      });
  }

  describe('diferencias (AC-15.13)', () => {
    it('archivo que coincide con el sistema no marca diferencias', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
        { comercio: 'Farmacia', fecha: '2027-01-07', total: 250.5 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(res.body.data.diferencias).toEqual([]);
    });

    it('línea del resumen sin consumo en el sistema se marca como faltante_en_sistema', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([
        expect.objectContaining({
          tipo: 'faltante_en_sistema',
          linea_resumen: expect.objectContaining({
            comercio: 'Farmacia',
            monto: 250.5,
          }),
        }),
      ]);
    });

    it('consumo del sistema sin línea en el resumen se marca como faltante_en_resumen', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
        { comercio: 'Farmacia', fecha: '2027-01-07', total: 250.5 },
        { comercio: 'Libreria', fecha: '2027-01-09', total: 800 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([
        expect.objectContaining({ tipo: 'faltante_en_resumen' }),
      ]);
    });

    it('monto distinto se marca con tolerancia 0 (monto_distinto)', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-monto-distinto.csv'),
        'resumen-monto-distinto.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([
        expect.objectContaining({
          tipo: 'monto_distinto',
          monto_resumen: 1005,
          monto_sistema: 1000,
        }),
      ]);
    });

    it('fecha distinta se marca (fecha_distinta)', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-fecha-distinta.csv'),
        'resumen-fecha-distinta.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([
        expect.objectContaining({
          tipo: 'fecha_distinta',
          fecha_resumen: '2027-01-06',
          fecha_sistema: '2027-01-05',
        }),
      ]);
    });

    it('una cuota de compra en 3 cuotas se concilia contra la línea "<comercio> 1/3"', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Heladera', fecha: '2027-01-05', total: 3000, cuotas: 3 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        Buffer.from('fecha,comercio,monto\n2027-01-05,Heladera 1/3,1000\n'),
        'cuota.csv',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([]);
    });
  });

  describe('validación del archivo', () => {
    it('tipo no permitido responde 400 y no crea la conciliación', async () => {
      const { p, tarjetaId, resumenId } = await escenario();

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('no-permitido.csv'),
        'no-permitido.csv',
      );

      expect(res.status).toBe(400);
      const [{ cantidad }] = await db.query(
        `SELECT COUNT(*)::int AS cantidad FROM conciliaciones_resumen WHERE resumen_id = $1`,
        [resumenId],
      );
      expect(cantidad).toBe(0);
    });

    it('archivo mayor a 5 MiB responde 413', async () => {
      const { p, tarjetaId, resumenId } = await escenario();

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        Buffer.alloc(LIMITE + 1, 0x61),
        'grande.csv',
      );

      expect(res.status).toBe(413);
    });

    it('archivo vacío responde 400', async () => {
      const { p, tarjetaId, resumenId } = await escenario();

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-vacio.csv'),
        'resumen-vacio.csv',
      );

      expect(res.status).toBe(400);
    });

    it('archivo corrupto responde 400', async () => {
      const { p, tarjetaId, resumenId } = await escenario();

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-corrupto.csv'),
        'resumen-corrupto.csv',
      );

      expect(res.status).toBe(400);
    });

    it('XLSX válido se concilia (201)', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
        { comercio: 'Farmacia', fecha: '2027-01-07', total: 250.5 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-valido.xlsx'),
        'resumen-valido.xlsx',
      );

      expect(res.status).toBe(201);
      expect(res.body.data.diferencias).toEqual([]);
    });

    it('PDF real: la validación lo acepta, pero la conciliación responde 400 "formato no soportado" y no crea nada', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-pdf.pdf'),
        'resumen-pdf.pdf',
      );

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toMatch(/formato no soportado/i);
      const [{ cantidad }] = await db.query(
        `SELECT COUNT(*)::int AS cantidad FROM conciliaciones_resumen WHERE resumen_id = $1`,
        [resumenId],
      );
      expect(cantidad).toBe(0);
    });
  });

  describe('pertenencia y repetición', () => {
    it('resumen de otra tarjeta del mismo usuario responde 404', async () => {
      const { p, tarjetaId, resumenId } = await escenario();
      // Control positivo: el resumen propio sí se concilia (evita un 404 por ruta inexistente).
      const propio = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );
      expect(propio.status).toBe(201);

      const otraCuenta = await crearCuenta(db, p.id, 0);
      const otraTarjeta = await crearTarjeta(
        { ...p, cuentaId: otraCuenta.id },
        'FR15 otra tarjeta',
      );
      const resumenDeOtra = await sembrarResumen(p.id, otraTarjeta);

      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenDeOtra}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(res.status).toBe(404);
    });

    it('resumen de otro usuario responde 404 y no crea nada', async () => {
      const dueno = await escenario();
      const otro = await crearPersona(app, db, 0);
      // Control positivo: el dueño sí puede conciliar su resumen.
      const propio = await subir(
        dueno.p,
        `/tarjetas/${dueno.tarjetaId}/resumenes/${dueno.resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );
      expect(propio.status).toBe(201);
      const contar = async () => {
        const filas = await db.query(
          `SELECT id FROM conciliaciones_resumen WHERE resumen_id = $1`,
          [dueno.resumenId],
        );
        return filas as { id: string }[];
      };
      const antes = await contar();

      const res = await subir(
        otro,
        `/tarjetas/${dueno.tarjetaId}/resumenes/${dueno.resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(res.status).toBe(404);
      // El intento del otro usuario no cambia nada y la única fila sigue siendo la del dueño.
      const despues = await contar();
      expect(despues.length).toBe(antes.length);
      expect(despues).toHaveLength(1);
      expect(despues[0].id).toBe(propio.body.data.id);
    });

    it('reconciliar el mismo resumen dos veces responde 409 con el id existente y no duplica', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);
      const primera = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );
      expect(primera.status).toBe(201);

      const segunda = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );

      expect(segunda.status).toBe(409);
      expect(JSON.stringify(segunda.body)).toContain(primera.body.data.id);
      const [{ cantidad }] = await db.query(
        `SELECT COUNT(*)::int AS cantidad FROM conciliaciones_resumen WHERE resumen_id = $1`,
        [resumenId],
      );
      expect(cantidad).toBe(1);
    });
  });

  describe('retención del archivo (24 h) y base', () => {
    it('la tabla no guarda el contenido del archivo (ninguna columna bytea)', async () => {
      const [{ existe }] = await db.query(
        `SELECT to_regclass('conciliaciones_resumen') IS NOT NULL AS existe`,
      );
      expect(existe).toBe(true);
      const filas = await db.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'conciliaciones_resumen' AND data_type = 'bytea'`,
      );

      expect(filas).toEqual([]);
    });

    it('el archivo se borra del disco y la base limpia su ruta pasadas las 24 h', async () => {
      const { p, tarjetaId, resumenId } = await escenario([
        { comercio: 'Super Norte', fecha: '2027-01-05', total: 1000 },
      ]);
      const res = await subir(
        p,
        `/tarjetas/${tarjetaId}/resumenes/${resumenId}/conciliacion`,
        csv('resumen-coincide.csv'),
        'resumen-coincide.csv',
      );
      expect(res.status).toBe(201);
      const [{ archivo_ruta }] = await db.query(
        `SELECT archivo_ruta FROM conciliaciones_resumen WHERE id = $1`,
        [res.body.data.id],
      );
      expect(existsSync(archivo_ruta)).toBe(true);

      const vencido = new Date(Date.now() + 25 * 60 * 60 * 1000);
      await app.get(ArchivoConciliacionService).purgarVencidos(vencido);

      expect(existsSync(archivo_ruta)).toBe(false);
      const [fila] = await db.query(
        `SELECT archivo_ruta FROM conciliaciones_resumen WHERE id = $1`,
        [res.body.data.id],
      );
      expect(fila.archivo_ruta).toBeNull();
    });
  });
});
