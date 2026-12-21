import { cifrar } from '../support/cifrado';
import { execFileSync } from 'child_process';
import { AuthInterfaceRepository } from '@/auth/repository/auth.interface.repository';
import { UsuarioInterfaceRepository } from '@/api/usuario/repository/usuario.interface.repository';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthService } from '@/auth/services/auth.service';
import { TokenService } from '@/api/token/service/token.service';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { randomUUID } from 'crypto';
import { crearApp, crearPersona, sql } from '../support/app';

// MySQL comparaba sin distinguir mayúsculas; PostgreSQL sí distingue.
describe('Comportamiento que MySQL daba gratis', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  it('el email se busca sin distinguir mayúsculas', async () => {
    const p = await crearPersona(app, db);
    const email = p.email.toUpperCase();
    const auth = app.get(AuthInterfaceRepository, { strict: false });
    const usuarios = app.get(UsuarioInterfaceRepository, { strict: false });

    expect((await auth.obtenerPorEmail(email))?.id).toBe(p.id);
    expect(await usuarios.usuarioYaExiste(email)).toBe(true);
  });

  it('AC-01.1: no hay dos cuentas con el mismo nombre', async () => {
    const p = await crearPersona(app, db);
    const cuenta = { saldo: 0, moneda: 'ARS', tipo: 'Efectivo' };
    await p.post('/cuentas', { ...cuenta, nombre: 'Banco' }).expect(201);
    await p.post('/cuentas', { ...cuenta, nombre: 'BANCO' }).expect(400);
    await p.post('/cuentas', { ...cuenta, nombre: 'Otra' }).expect(201);
  });

  it('las categorías tampoco se repiten por mayúsculas', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/categorias', { nombre: 'SUPER', tipo: 'Egreso' })
      .expect(409);
  });

  it('AC-02.2: el mismo nombre vale en el otro tipo', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/categorias', { nombre: 'super', tipo: 'Ingreso' })
      .expect(201);
  });

  it('AC-02.3: una categoría con movimientos no cambia de tipo', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'x',
        movimiento: 1,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
      })
      .expect(201);
    await p.put(`/categorias/${p.egresoId}`, { tipo: 'Ingreso' }).expect(400);
  });

  it('de la cuenta se guardan 4 dígitos y el saldo no se edita', async () => {
    const p = await crearPersona(app, db);
    await p
      .post('/cuentas', {
        nombre: 'Sueldo',
        saldo: 100,
        moneda: 'ARS',
        tipo: 'Cuenta Bancaria',
        nro_cuenta: '0001-2345678',
      })
      .expect(201);
    const [creada] = await db.query(
      "SELECT id, nro_cuenta, saldo FROM cuentas WHERE nombre = 'Sueldo'",
    );
    expect(creada.nro_cuenta).toBe('5678');
    await p
      .put(`/cuentas/${creada.id}`, { saldo: 999999, nro_cuenta: '9999999' })
      .expect(200);
    const res = await p.get(`/cuentas/${creada.id}`).expect(200);
    expect(res.body.data.saldo).toBe(100);
    expect(res.body.data.nroCuenta).toBe('9999');
  });

  it.each([
    { movimiento: 0 },
    { movimiento: -5 },
    { estado: 2 },
    { concepto: '' },
  ])('un movimiento inválido responde 400: %p', async (cambio) => {
    const p = await crearPersona(app, db);
    await p
      .post('/movimientos', {
        tipo: 'Egreso',
        estado: 1,
        fecha: '2026-12-01',
        concepto: 'x',
        movimiento: 1,
        categoria_id: p.egresoId,
        cuenta_id: p.cuentaId,
        ...cambio,
      })
      .expect(400);
  });

  it('login, verificación y cambio de clave siguen funcionando', async () => {
    const auth = app.get(AuthService, { strict: false });
    const tokens = app.get(TokenService, { strict: false });
    const p = await crearPersona(app, db);
    const clave = 'Clave123!';
    await db.query('UPDATE usuarios SET password_hash = $1 WHERE id = $2', [
      await hashPassword(clave),
      p.id,
    ]);

    const sesion = await auth.login({ email: p.email, password: clave });
    expect(sesion.id).toBe(p.id);

    await p
      .put(`/usuarios/${p.id}`, {})
      .set(
        'X-Client-Data',
        cifrar({
          email: p.email,
          old_password: clave,
          password: 'Otra456!x',
          confirm_password: 'Otra456!x',
        }),
      )
      .expect(200);

    const tokenId = randomUUID();
    await tokens.saveToken({
      token: 't',
      email: p.email,
      isUsed: false,
      token_id: tokenId,
    });
    const guardado = await tokens.findByTokenId(tokenId);
    await tokens.updateToken(guardado.id, { isUsed: true });
    expect((await tokens.findByTokenId(tokenId)).isUsed).toBe(true);
  });

  it('el SQL de verificación y los seeds corren, los seeds dos veces', async () => {
    // La 003 es una migración ya registrada: no se edita. En una base con la
    // 008, el tipo cruzado lo rechaza CM009 antes que la clave foránea (eso se
    // prueba en movimientos-fr03); aquí solo se acepta ese código en memoria.
    const original = sql('003_verificacion.sql');
    const aceptaCm009 = original.replace(
      'EXCEPTION WHEN foreign_key_violation THEN',
      "EXCEPTION WHEN foreign_key_violation OR SQLSTATE 'CM009' THEN",
    );
    expect(aceptaCm009).not.toBe(original);
    const limpio = aceptaCm009.replace(/^\\.*$/gm, '');
    await db.query(limpio);

    const sembrar = (clave: string) =>
      execFileSync('node', ['database/seed.js', 'seeds'], {
        env: { ...process.env, NODE_ENV: 'development', SEED_PASSWORD: clave },
        stdio: 'pipe',
      });
    // Sin clave no se siembra: el repositorio no trae ninguna.
    expect(() => sembrar('')).toThrow(/SEED_PASSWORD/);

    const clave = `Aa1!${randomUUID()}`;
    sembrar(clave);
    sembrar(clave);

    const auth = app.get(AuthService, { strict: false });
    const sesion = await auth.login({
      email: 'demo@cierremes.local',
      password: clave,
    });
    expect(sesion.id).toBe('22222222-2222-2222-2222-222222222222');
    const [{ saldo }] = await db.query(
      "SELECT saldo FROM cuentas WHERE id = 'a0000000-0000-4000-8000-000000000001'",
    );
    expect(saldo).toBe('-2350.75');
  });
});
