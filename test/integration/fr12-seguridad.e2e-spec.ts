import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { crearApp, crearPersona, saldoDe } from '../support/app';
import { cifrar } from '../support/cifrado';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';

// FR-12 Seguridad y privacidad: integración con base temporal (cierremes_test).
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// Cubre AC-12.1 (404 ante IDs ajenos, sin filtrar datos), AC-12.2 (listados sin
// password/token/email) y AC-12.5 (sin token o con token inválido: 401).
// Se ejecuta con: npm run test:integration -- fr12

type Persona = Awaited<ReturnType<typeof crearPersona>>;

const ID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('FR-12 Seguridad y privacidad (integración)', () => {
  let app: INestApplication;
  let db: DataSource;
  let a: Persona;
  let b: Persona;
  let movimientoIdDeA: string;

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
        concepto: 'compra-secreta-de-A',
        movimiento: 100,
        categoria_id: a.egresoId,
        cuenta_id: a.cuentaId,
      })
      .expect(201);
    const fila = await db
      .getRepository('MovimientoEntity')
      .findOne({ where: { usuario: { id: a.id } } });
    movimientoIdDeA = fila.id;
  });

  describe('AC-12.1: un ID de otro usuario responde 404 y no muestra datos', () => {
    it('B no lee el movimiento de A ni ve su concepto en el error', async () => {
      const res = await b.get(`/movimientos/${movimientoIdDeA}`).expect(404);

      expect(JSON.stringify(res.body)).not.toContain('compra-secreta-de-A');
    });

    it('B no modifica el movimiento de A y el saldo de A no cambia', async () => {
      await b
        .put(`/movimientos/${movimientoIdDeA}`, { movimiento: 1 })
        .expect(404);
      await b.delete(`/movimientos/${movimientoIdDeA}`).expect(404);

      expect(await saldoDe(db, a.cuentaId)).toBe(400);
    });

    it('B no lee ni renombra la cuenta ni la categoría de A', async () => {
      const cuentaA = await db
        .getRepository('CuentaEntity')
        .findOne({ where: { id: a.cuentaId } });
      const lectura = await b.get(`/cuentas/${a.cuentaId}`).expect(404);
      expect(JSON.stringify(lectura.body)).not.toContain(cuentaA.nombre);

      await b
        .put(`/categorias/${a.egresoId}`, { nombre: 'robado' })
        .expect(404);
      const categoria = await db
        .getRepository('CategoriaEntity')
        .findOne({ where: { id: a.egresoId } });
      expect(categoria.nombre).toBe('Super');
    });

    it('B recibe 404, no 403, para IDs inexistentes y para IDs de A', async () => {
      const inexistente = await b.get(`/movimientos/${ID_INEXISTENTE}`);
      const ajeno = await b.get(`/movimientos/${movimientoIdDeA}`);

      expect(inexistente.status).toBe(404);
      expect(ajeno.status).toBe(404);
      expect(ajeno.body.message).toEqual(inexistente.body.message);
      expect(ajeno.body.messageException).toEqual(
        inexistente.body.messageException,
      );
    });
  });

  describe('AC-12.2: listados sin datos de otros usuarios', () => {
    it('GET /movimientos de B no contiene password, token, email ni datos de A', async () => {
      const res = await b.get('/movimientos?page=1&limit=10').expect(200);
      const texto = JSON.stringify(res.body);

      expect(texto).not.toContain(a.email);
      expect(texto).not.toContain('hash-secreto');
      expect(texto).not.toContain('token-secreto-');
      expect(texto).not.toContain('compra-secreta-de-A');
      expect(texto).not.toMatch(/"(password|token|email)"/);
    });

    it('GET /cuentas de B no contiene password, token, email ni datos de A', async () => {
      const res = await b.get('/cuentas?page=1&limit=10').expect(200);
      const texto = JSON.stringify(res.body);

      expect(texto).not.toContain(a.email);
      expect(texto).not.toContain('hash-secreto');
      expect(texto).not.toContain('token-secreto-');
      expect(texto).not.toMatch(/"(password|token|email)"/);
      expect(texto).not.toContain(a.cuentaId);
    });

    it('GET /cuentas y /movimientos de A tampoco exponen password, token ni email', async () => {
      const cuentas = await a.get('/cuentas?page=1&limit=10').expect(200);
      const movimientos = await a
        .get('/movimientos?page=1&limit=10')
        .expect(200);

      for (const res of [cuentas, movimientos]) {
        expect(JSON.stringify(res.body)).not.toMatch(
          /"(password|token|email)"/,
        );
      }
    });
  });

  describe('AC-12.3: carrera de intentos fallidos en la base', () => {
    // Con 5 intentos en paralelo, cada uno debe sumar 1 al contador. Si dos leen el
    // mismo valor y escriben lo mismo, el contador queda por debajo de 5 y el bloqueo
    // no se aplica. Se repite en varias rondas con usuarios nuevos para que la falla
    // aparezca con más probabilidad.
    const RONDAS = 3;
    const INTENTOS_EN_PARALELO = 5;

    it.each(Array.from({ length: RONDAS }, (_, i) => i + 1))(
      'ronda %i: 5 logins incorrectos en paralelo suman 5 y bloquean la cuenta',
      async () => {
        const CLAVE_BUENA = 'Clave-Carrera-1';
        const p = await crearPersona(app, db);
        await db
          .getRepository('UsuarioEntity')
          .update(p.id, { password: await hashPassword(CLAVE_BUENA) });

        const intentos = Array.from({ length: INTENTOS_EN_PARALELO }, () =>
          request(app.getHttpServer())
            .post('/auth/iniciarsesion')
            .set(
              'X-Client-Data',
              cifrar({ email: p.email, password: 'Clave-Mala-7' }),
            ),
        );
        const respuestas = await Promise.all(intentos);

        const fila = await db
          .getRepository('UsuarioEntity')
          .findOne({ where: { id: p.id } });
        const codigos = respuestas.map((r) => r.status);

        expect(fila.intentosFallidos).toBe(INTENTOS_EN_PARALELO);
        expect(fila.bloqueadoHasta).not.toBeNull();
        expect(codigos.filter((c) => c === 423).length).toBeGreaterThanOrEqual(
          1,
        );
        expect(codigos.every((c) => c === 400 || c === 423)).toBe(true);
      },
    );
  });

  describe('AC-12.5: endpoints privados sin token responden 401', () => {
    it.each([
      ['get', '/perfil'],
      ['put', '/perfil'],
      ['delete', '/perfil'],
      ['get', '/cuentas'],
      ['get', '/categorias'],
      ['get', '/movimientos'],
      ['get', '/presupuestos'],
      ['get', '/recurrentes'],
      ['get', '/tipos-cambio'],
      ['get', '/consolidado'],
      ['get', '/auth/profile'],
    ])('AC-12.5: %s %s sin Authorization responde 401', async (metodo, url) => {
      await request(app.getHttpServer())[metodo](url).expect(401);
    });

    it('AC-12.5: un token con firma incorrecta responde 401', async () => {
      const falso = new JwtService().sign(
        { id: a.id, email: a.email },
        { secret: 'otro-secreto' },
      );

      await request(app.getHttpServer())
        .get('/movimientos')
        .set('Authorization', `Bearer ${falso}`)
        .expect(401);
    });

    it('AC-12.5: un token basura responde 401 en endpoints privados', async () => {
      await request(app.getHttpServer())
        .get('/cuentas')
        .set('Authorization', 'Bearer no-es-un-jwt')
        .expect(401);
    });

    it('AC-12.5 (control): el login sigue siendo público y responde 400 con datos inválidos', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/iniciarsesion')
        .set('X-Client-Data', cifrar({ email: 'no-es-email', password: 'x' }))
        .expect(400);
      expect(res.body.messageException).not.toBe('Solicitud no válida');
    });
  });
});
