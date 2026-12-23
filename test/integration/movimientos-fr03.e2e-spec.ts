import type { Response as SuperResponse } from 'superagent';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { crearApp, crearCuenta, crearPersona, saldoDe } from '../support/app';

// FR-03 (issue #34). Pruebas escritas antes del código: deben fallar hasta
// que se implementen los campos contraparte y nota, y los triggers 008.
const PAGADO = 1;
const PENDIENTE = 0;
const ZONA = 'America/Argentina/Cordoba';

/**
 * Un 400 por campo desconocido (p. ej. transferencia_tipo mientras no exista)
 * no prueba la regla: whitelist + forbidNonWhitelisted lo responden igual.
 */
const sinCampoNoPermitido = (res: { body: unknown }) => {
  expect(JSON.stringify(res.body)).not.toMatch(/should not exist/);
};

/** Lee el cuerpo crudo (bytes), sin decodificar, para ver el BOM. */
const binario = (
  res: SuperResponse,
  cb: (err: Error | null, body: Buffer) => void,
) => {
  const flujo = res as unknown as NodeJS.ReadableStream;
  const trozos: Buffer[] = [];
  flujo.on('data', (c: Buffer) => trozos.push(c));
  flujo.on('end', () => cb(null, Buffer.concat(trozos)));
};

/** Fecha de hoy en Córdoba (YYYY-MM-DD), independiente de la zona del proceso. */
const hoyEnCordoba = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const diaSiguiente = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('FR-03 Movimientos (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  type Persona = Awaited<ReturnType<typeof crearPersona>>;

  const mov = (p: Persona, extra: object = {}) => ({
    tipo: 'Egreso',
    estado: PAGADO,
    fecha: '2026-12-01',
    concepto: 'compra',
    movimiento: 100,
    categoria_id: p.egresoId,
    cuenta_id: p.cuentaId,
    ...extra,
  });

  const alta = async (p: Persona, extra: object = {}) => {
    await p.post('/movimientos', mov(p, extra)).expect(201);
    const [fila] = await db.query(
      'SELECT id FROM movimientos WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1',
      [p.id],
    );
    return fila.id as string;
  };

  const fila = async (id: string) =>
    (
      await db.query(
        'SELECT contraparte, nota, deleted_at, importe FROM movimientos WHERE id = $1',
        [id],
      )
    )[0];

  /** Error de la base, con su código SQLSTATE o personalizado. */
  const errorDeBase = async (promesa: Promise<unknown>) => {
    const error = (await promesa.catch((e: unknown) => e)) as {
      code?: string;
      driverError?: { code?: string; constraint?: string };
      message?: string;
    };
    return {
      code: error?.driverError?.code ?? error?.code,
      constraint: error?.driverError?.constraint,
      message: error?.message ?? '',
    };
  };

  // --- AC-03.1 ------------------------------------------------------------

  it('AC-03.1: egreso pagado de 100 sobre 500 deja 400; pendiente deja 500', async () => {
    const pagado = await crearPersona(app, db, 500);
    await alta(pagado);
    expect(await saldoDe(db, pagado.cuentaId)).toBe(400);

    const pendiente = await crearPersona(app, db, 500);
    await alta(pendiente, { estado: PENDIENTE });
    expect(await saldoDe(db, pendiente.cuentaId)).toBe(500);
  });

  // --- AC-03.2 ------------------------------------------------------------

  it('AC-03.2: pendiente de 100 pasa a pagado y descuenta 100 una sola vez', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, { estado: PENDIENTE });
    await p.put(`/movimientos/${id}`, { estado: PAGADO }).expect(200);
    await p.put(`/movimientos/${id}`, { estado: PAGADO }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(400);
  });

  // --- AC-03.3 ------------------------------------------------------------

  it('AC-03.3: editar de 100 a 150 descuenta 50 adicionales', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { movimiento: 150 }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(350);
  });

  it('AC-03.3: cambiar la cuenta mueve el saldo de ambas', async () => {
    const p = await crearPersona(app, db, 500);
    const destino = await crearCuenta(db, p.id, 0);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { cuenta_id: destino.id }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
    expect(await saldoDe(db, destino.id)).toBe(-100);
  });

  // --- AC-03.4 ------------------------------------------------------------

  it('AC-03.4: borrar un ingreso pagado de 200 resta 200; restaurarlo los vuelve a sumar', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      movimiento: 200,
    });
    expect(await saldoDe(db, p.cuentaId)).toBe(700);

    await p.delete(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);

    await p.post(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(700);
  });

  // --- AC-03.5 ------------------------------------------------------------

  it('AC-03.5: categoría de ingreso en un egreso da 400 con mensaje explicativo', async () => {
    const p = await crearPersona(app, db, 500);
    const res = await p
      .post('/movimientos', mov(p, { categoria_id: p.ingresoId }))
      .expect(400)
      .expect(sinCampoNoPermitido);
    expect(JSON.stringify(res.body)).toMatch(/tipo/i);
  });

  it('AC-03.5: categoría de otro usuario da 404 (no revela que existe), no 500', async () => {
    const p = await crearPersona(app, db, 500);
    const ajena = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', mov(p, { categoria_id: ajena.egresoId }))
      .expect(404);
  });

  it('AC-03.5: la base rechaza categoría de otro tipo (CM009) con su código', async () => {
    const p = await crearPersona(app, db, 500);
    const error = await errorDeBase(
      db.query(
        `INSERT INTO movimientos (tipo, estado, fecha, concepto, importe,
           categoria_id, cuenta_id, usuario_id)
         VALUES ('Egreso', 1, '2026-12-01', 'x', 10, $1, $2, $3)`,
        [p.ingresoId, p.cuentaId, p.id],
      ),
    );
    // El SQLSTATE no llega a QueryFailedError en esta app: se verifica el mensaje del trigger.
    expect(error.message).toMatch(/categoría no corresponde al tipo/);
  });

  // --- AC-03.6 ------------------------------------------------------------

  it('AC-03.6: crear, editar y borrar pendientes no cambia el saldo', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, { estado: PENDIENTE });
    expect(await saldoDe(db, p.cuentaId)).toBe(500);

    await p.put(`/movimientos/${id}`, { movimiento: 150 }).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);

    await p.delete(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  // --- AC-03.7 ------------------------------------------------------------

  it('AC-03.7: contraparte "Juan Pérez" y nota se guardan y vuelven en el detalle', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      contraparte: 'Juan Pérez',
      nota: 'Pagado en efectivo',
    });
    const guardada = await fila(id);
    expect(guardada.contraparte).toBe('Juan Pérez');
    expect(guardada.nota).toBe('Pagado en efectivo');

    const res = await p.get(`/movimientos/${id}`).expect(200);
    expect(res.body.data.contraparte).toBe('Juan Pérez');
    expect(res.body.data.nota).toBe('Pagado en efectivo');
  });

  it('AC-03.7: un gasto común sin contraparte se guarda igual', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    const guardada = await fila(id);
    expect(guardada.contraparte).toBeNull();
    expect(await saldoDe(db, p.cuentaId)).toBe(400);
  });

  // --- Contraparte y nota (extras) ----------------------------------------

  it('contraparte vacía o solo espacios se rechaza con mensaje y no se guarda', async () => {
    const p = await crearPersona(app, db, 500);
    const res = await p
      .post('/movimientos', mov(p, { contraparte: '   ' }))
      .expect(400)
      .expect(sinCampoNoPermitido);
    expect(JSON.stringify(res.body)).toMatch(
      /contraparte.*(vac[ií]a|espacios)/i,
    );
    const [{ total }] = await db.query(
      'SELECT count(*)::int AS total FROM movimientos WHERE usuario_id = $1',
      [p.id],
    );
    expect(total).toBe(0);
  });

  it('la base rechaza contraparte en blanco (23514, ck_mov_contraparte)', async () => {
    const p = await crearPersona(app, db, 500);
    const error = await errorDeBase(
      db.query(
        `INSERT INTO movimientos (tipo, estado, fecha, concepto, importe,
           categoria_id, cuenta_id, usuario_id, contraparte)
         VALUES ('Egreso', 1, '2026-12-01', 'x', 10, $1, $2, $3, '   ')`,
        [p.egresoId, p.cuentaId, p.id],
      ),
    );
    // El SQLSTATE no llega a QueryFailedError en esta app: se verifica el nombre de la constraint en el mensaje.
    expect(error.message).toMatch(/ck_mov_contraparte/);
  });

  it('nota se guarda tal cual y se puede omitir', async () => {
    const p = await crearPersona(app, db, 500);
    const conNota = await alta(p, { nota: 'Factura 0042' });
    const sinNota = await alta(p);
    expect((await fila(conNota)).nota).toBe('Factura 0042');
    expect((await fila(sinNota)).nota).toBeNull();
  });

  it('importe con más de 2 decimales se rechaza (400)', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', mov(p, { movimiento: 100.125 }))
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  // --- Fecha futura (008, CM008) ------------------------------------------

  it('fecha futura con estado Pagado da 400 (CM008)', async () => {
    const p = await crearPersona(app, db, 500);
    const res = await p
      .post(
        '/movimientos',
        mov(p, { fecha: diaSiguiente(hoyEnCordoba()), estado: PAGADO }),
      )
      .expect(400)
      .expect(sinCampoNoPermitido);
    expect(JSON.stringify(res.body)).toMatch(/Pendiente/);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  it('fecha futura con estado Pendiente se permite', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post(
        '/movimientos',
        mov(p, { fecha: diaSiguiente(hoyEnCordoba()), estado: PENDIENTE }),
      )
      .expect(201);
  });

  it('pasar a Pagado un pendiente con fecha futura da 400 y no cambia el saldo', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      fecha: diaSiguiente(hoyEnCordoba()),
      estado: PENDIENTE,
    });
    await p
      .put(`/movimientos/${id}`, { estado: PAGADO })
      .expect(400)
      .expect(sinCampoNoPermitido);
    expect(await saldoDe(db, p.cuentaId)).toBe(500);
  });

  it('pagado con fecha de hoy en Córdoba se permite', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', mov(p, { fecha: hoyEnCordoba(), estado: PAGADO }))
      .expect(201);
  });

  // --- Zona horaria de la conexión (Larry la fija) -------------------------

  it('la conexión a PostgreSQL usa la zona America/Argentina/Cordoba', async () => {
    const [{ zona }] = await db.query(
      `SELECT current_setting('TimeZone') AS zona`,
    );
    expect(zona).toBe(ZONA);
  });

  it('current_date del servidor es el día de hoy en Córdoba (cerca de medianoche puede fallar si la zona es UTC)', async () => {
    const [{ hoy }] = await db.query(
      `SELECT to_char(current_date, 'YYYY-MM-DD') AS hoy`,
    );
    expect(hoy).toBe(hoyEnCordoba());
  });

  // --- Cuenta archivada (008, CM007) --------------------------------------

  it('alta de movimiento en cuenta archivada da 409 (CM007)', async () => {
    const p = await crearPersona(app, db, 500);
    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      p.cuentaId,
    ]);
    const res = await p.post('/movimientos', mov(p)).expect(409);
    expect(JSON.stringify(res.body)).toMatch(/archivada/i);
  });

  it('mudar un movimiento a una cuenta archivada da 409 (CM007)', async () => {
    const p = await crearPersona(app, db, 500);
    const archivada = await crearCuenta(db, p.id, 0);
    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      archivada.id,
    ]);
    const id = await alta(p);
    await p.put(`/movimientos/${id}`, { cuenta_id: archivada.id }).expect(409);
  });

  it('editar un movimiento que ya estaba en una cuenta archivada sigue permitido', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      p.cuentaId,
    ]);
    await p.put(`/movimientos/${id}`, { concepto: 'corregido' }).expect(200);
  });

  it('restaurar un borrado en cuenta archivada reaplica el saldo', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      movimiento: 200,
    });
    await p.delete(`/movimientos/${id}`).expect(200);
    await db.query('UPDATE cuentas SET archivada_en = now() WHERE id = $1', [
      p.cuentaId,
    ]);
    await p.post(`/movimientos/${id}`).expect(200);
    expect(await saldoDe(db, p.cuentaId)).toBe(700);
  });

  // --- AC-03.7 export (GET /movimientos/export, CSV) -----------------------

  it('AC-03.7 export: CSV con cabecera fecha,descripción,monto,cuenta,categoría,estado,contraparte', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p, { contraparte: 'Juan Pérez' });
    await alta(p);

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const [cabecera] = res.text.trim().split(/\r?\n/);
    expect(cabecera).toBe(
      'fecha,descripción,monto,cuenta,categoría,estado,contraparte',
    );
  });

  it('AC-03.7 export: la fila con contraparte la muestra; sin contraparte la celda queda vacía', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p, { contraparte: 'Juan Pérez' });
    await alta(p);

    const res = await p.get('/movimientos/export').expect(200);
    const filas = res.text.trim().split(/\r?\n/).slice(1);
    expect(filas).toHaveLength(2);

    const conContraparte = filas.filter((f) => f.includes('Juan Pérez'));
    expect(conContraparte).toHaveLength(1);

    const sinContraparte = filas.filter((f) => !f.includes('Juan Pérez'));
    expect(sinContraparte).toHaveLength(1);
    expect(sinContraparte[0].endsWith(',')).toBe(true);
  });

  it('AC-03.7 export (RFC 4180): campo con coma y comillas va entre comillas y las comillas internas se duplican', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p, {
      concepto: 'almuerzo, "el bueno"',
      contraparte: 'Pérez, Juan',
    });

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.text).toContain('"almuerzo, ""el bueno"""');
    expect(res.text).toContain('"Pérez, Juan"');
  });

  it.each([
    ['=', '=1+1'],
    ['+', '+5'],
    ['-', '-3'],
    ['@', '@SUMA(A1)'],
  ])(
    'AC-03.7 export (inyección): una celda que empieza con %s se escapa con comilla simple',
    async (_prefijo, concepto) => {
      const p = await crearPersona(app, db, 500);
      await alta(p, { concepto });

      const res = await p.get('/movimientos/export').expect(200);
      const celdas = res.text.trim().split(/\r?\n/)[1].split(',');
      expect(celdas).toContain(`'${concepto}`);
      expect(celdas).not.toContain(concepto);
    },
  );

  it('AC-03.7 export: fecha en AAAA-MM-DD y monto con punto decimal sin separador de miles', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, {
      fecha: '2026-12-01',
      concepto: 'compra',
      movimiento: 1234.5,
    });

    const res = await p.get('/movimientos/export').expect(200);
    const fila = res.text.trim().split(/\r?\n/)[1];
    const [fecha, , monto] = fila.split(',');
    expect(fecha).toBe('2026-12-01');
    expect(monto).toMatch(/^1234\.5(0)?$/);
    expect(res.text).not.toMatch(/1[.,]234[.,]5/);
  });

  it('AC-03.7 export: filtra por rango desde/hasta (solo movimientos dentro del rango)', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, { fecha: '2026-10-01', concepto: 'antes' });
    await alta(p, { fecha: '2026-11-15', concepto: 'dentro' });
    await alta(p, { fecha: '2026-12-01', concepto: 'despues' });

    const res = await p
      .get('/movimientos/export?desde=2026-11-01&hasta=2026-11-30')
      .expect(200);
    expect(res.text).toContain('dentro');
    expect(res.text).not.toContain('antes');
    expect(res.text).not.toContain('despues');
  });

  it('AC-03.7 export: solo incluye movimientos del usuario autenticado', async () => {
    const p = await crearPersona(app, db, 500);
    const otro = await crearPersona(app, db, 500);
    await alta(p, { concepto: 'propio' });
    await alta(otro, { concepto: 'ajeno-de-otro-usuario' });

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.text).toContain('propio');
    expect(res.text).not.toContain('ajeno-de-otro-usuario');
  });

  it('AC-03.7 export: cabeceras Content-Disposition attachment con nombre .csv y Content-Type text/csv; charset=utf-8', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p);

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.headers['content-disposition']).toMatch(
      /^attachment;\s*filename="[^"]+\.csv"$/,
    );
    expect(res.headers['content-type']).toMatch(
      /^text\/csv;\s*charset=utf-8$/i,
    );
  });

  it('AC-03.7 export: sin contraparte la celda queda vacía y nunca aparece la palabra null', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p);

    const res = await p.get('/movimientos/export').expect(200);
    expect(res.text).not.toMatch(/\bnull\b/i);
    const [, fila] = res.text.trim().split(/\r?\n/);
    expect(fila.endsWith(',')).toBe(true);
  });

  // --- AC-03.6 total del mes (GET /movimientos/total?mes=AAAA-MM) ----------

  it('AC-03.6 total neto: ingresos pagados menos egresos pagados del mes; pendientes, borrados y otros meses no cuentan', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      fecha: '2026-11-10',
      movimiento: 200,
    });
    await alta(p, { fecha: '2026-11-20', movimiento: 50 });
    await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      fecha: '2026-11-25',
      movimiento: 300,
      estado: PENDIENTE,
    });
    await alta(p, { fecha: '2026-11-25', movimiento: 40, estado: PENDIENTE });
    const borrado = await alta(p, { fecha: '2026-11-12', movimiento: 30 });
    await p.delete(`/movimientos/${borrado}`).expect(200);
    await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      fecha: '2026-10-05',
      movimiento: 999,
    });

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(150);
  });

  it('AC-03.6 total neto: solo egresos pagados dan negativo', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, { fecha: '2026-11-10', movimiento: 80 });

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(-80);
  });

  it('AC-03.6 total: mover un pagado a otra cuenta no cambia el neto del mes', async () => {
    const p = await crearPersona(app, db, 5000);
    const destino = await crearCuenta(db, p.id, 0);
    const id = await alta(p, { fecha: '2026-11-10', movimiento: 100 });
    await p.put(`/movimientos/${id}`, { cuenta_id: destino.id }).expect(200);

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(-100);
  });

  it('AC-03.6 total: un mes sin movimientos pagados da 0', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, { fecha: '2026-11-25', movimiento: 300, estado: PENDIENTE });

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(0);
  });

  // --- Transferencias (migración 009, transferencia_tipo) -----------------
  // Supuesto: el campo de la API se llama transferencia_tipo (como el resto
  // de los campos del body). Si Larry usa otro nombre, se ajusta.

  const transferenciaDe = async (id: string) =>
    (
      await db.query(
        'SELECT transferencia_tipo FROM movimientos WHERE id = $1',
        [id],
      )
    )[0]?.transferencia_tipo;

  it('TR: un movimiento común nuevo queda con transferencia_tipo null', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    expect(await transferenciaDe(id)).toBeNull();
  });

  // Desde la 010 la interna son dos patas vinculadas: se crea con POST /transferencias.
  it('TR: interna se crea con sus dos patas (egreso e ingreso) por /transferencias (201)', async () => {
    const p = await crearPersona(app, db, 500);
    const destino = await crearCuenta(db, p.id, 0);
    await p
      .post('/transferencias', {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: destino.id,
        importe: 200,
        fecha: '2026-11-10',
        estado: 1,
      })
      .expect(201);
    const filas = await db.query(
      "SELECT tipo FROM movimientos WHERE usuario_id = $1 AND transferencia_tipo = 'interna' ORDER BY tipo",
      [p.id],
    );
    expect(filas.map((f: { tipo: string }) => f.tipo)).toEqual([
      'Egreso',
      'Ingreso',
    ]);
  });

  it('TR: externa como egreso con contraparte da 201', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      transferencia_tipo: 'externa',
      contraparte: 'María Gómez',
    });
    expect(await transferenciaDe(id)).toBe('externa');
  });

  it('TR: externa sin contraparte da 400', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', mov(p, { transferencia_tipo: 'externa' }))
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  it('TR: externa como Ingreso da 400', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post(
        '/movimientos',
        mov(p, {
          tipo: 'Ingreso',
          categoria_id: p.ingresoId,
          transferencia_tipo: 'externa',
          contraparte: 'Juan Pérez',
        }),
      )
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  it('TR: valor de transferencia_tipo fuera de la lista da 400', async () => {
    const p = await crearPersona(app, db, 500);
    await p
      .post('/movimientos', mov(p, { transferencia_tipo: 'otra' }))
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  it('TR: editar un común a externa sin contraparte da 400', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    await p
      .put(`/movimientos/${id}`, { transferencia_tipo: 'externa' })
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  it('TR: editar una externa a Ingreso da 400', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      transferencia_tipo: 'externa',
      contraparte: 'María Gómez',
    });
    await p
      .put(`/movimientos/${id}`, { tipo: 'Ingreso', categoria_id: p.ingresoId })
      .expect(400)
      .expect(sinCampoNoPermitido);
  });

  it('TR (base): ck_mov_transferencia_tipo rechaza un valor fuera de la lista', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    const error = await errorDeBase(
      db.query(
        "UPDATE movimientos SET transferencia_tipo = 'otra' WHERE id = $1",
        [id],
      ),
    );
    expect(error.message).toMatch(/ck_mov_transferencia_tipo/);
  });

  it('TR (base): ck_mov_transferencia_coherente rechaza externa sobre un ingreso', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p, {
      tipo: 'Ingreso',
      categoria_id: p.ingresoId,
      movimiento: 200,
    });
    const error = await errorDeBase(
      db.query(
        "UPDATE movimientos SET transferencia_tipo = 'externa', contraparte = 'Juan' WHERE id = $1",
        [id],
      ),
    );
    expect(error.message).toMatch(/ck_mov_transferencia_coherente/);
  });

  it('TR (base): ck_mov_transferencia_externa_contraparte rechaza externa sin contraparte', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    const error = await errorDeBase(
      db.query(
        "UPDATE movimientos SET transferencia_tipo = 'externa', contraparte = NULL WHERE id = $1",
        [id],
      ),
    );
    expect(error.message).toMatch(/ck_mov_transferencia_externa_contraparte/);
  });

  it('TR (base): una pata interna suelta con categoría común se rechaza (CM012)', async () => {
    const p = await crearPersona(app, db, 500);
    const id = await alta(p);
    const error = await db
      .query(
        "UPDATE movimientos SET transferencia_tipo = 'interna' WHERE id = $1",
        [id],
      )
      .catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
  });

  // --- Neto con transferencias -------------------------------------------

  it('TR neto: egreso común -100, interna fuera, externa -150, pendiente fuera: total -250', async () => {
    const p = await crearPersona(app, db, 5000);
    await alta(p, { fecha: '2026-11-10', movimiento: 100 });
    const otra = await crearCuenta(db, p.id, 0);
    await p
      .post('/transferencias', {
        cuenta_origen_id: p.cuentaId,
        cuenta_destino_id: otra.id,
        importe: 200,
        fecha: '2026-11-11',
        estado: 1,
      })
      .expect(201);
    await alta(p, {
      fecha: '2026-11-12',
      movimiento: 150,
      transferencia_tipo: 'externa',
      contraparte: 'María Gómez',
    });
    await alta(p, {
      fecha: '2026-11-13',
      movimiento: 999,
      estado: PENDIENTE,
      transferencia_tipo: 'externa',
      contraparte: 'Juan Pérez',
    });

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(-250);
  });

  it('TR neto: una externa borrada no cuenta en el total', async () => {
    const p = await crearPersona(app, db, 5000);
    const id = await alta(p, {
      fecha: '2026-11-12',
      movimiento: 150,
      transferencia_tipo: 'externa',
      contraparte: 'María Gómez',
    });
    await p.delete(`/movimientos/${id}`).expect(200);

    const res = await p.get('/movimientos/total?mes=2026-11').expect(200);
    expect(res.body.data.total).toBe(0);
  });

  // --- BOM UTF-8 del export (Excel lee el CSV como ANSI sin BOM) ----------

  it('BOM: el export empieza con BOM UTF-8 (EF BB BF), el resto es UTF-8 válido y el Content-Type sigue text/csv; charset=utf-8', async () => {
    const p = await crearPersona(app, db, 500);
    await alta(p, { concepto: 'café con medialunas' });

    const res = await p
      .get('/movimientos/export')
      .buffer(true)
      .parse(binario)
      .expect(200);
    const cuerpo = res.body as Buffer;
    expect(cuerpo.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(
      true,
    );

    const resto = cuerpo.subarray(3);
    const texto = resto.toString('utf8');
    expect(Buffer.from(texto, 'utf8').equals(resto)).toBe(true);
    expect(texto.split(/\r?\n/)[0]).toBe(
      'fecha,descripción,monto,cuenta,categoría,estado,contraparte',
    );
    expect(texto).toContain('café con medialunas');
    expect(res.headers['content-type']).toMatch(
      /^text\/csv;\s*charset=utf-8$/i,
    );
  });
});
