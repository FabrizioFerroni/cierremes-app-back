import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as request from 'supertest';
import { DataSource } from 'typeorm';

// Redis no forma parte de estos tests: caché en memoria con la misma interfaz.
// TEST_REDIS_REAL usa el cliente de verdad (tests de Redis caído).
jest.mock('@/shared/cache/redis.store', () => {
  const real = jest.requireActual('@/shared/cache/redis.store');
  const { memoryStore } = jest.requireActual('cache-manager');
  return {
    ...real,
    crearStoreRedis: () =>
      process.env.TEST_REDIS_REAL ? real.crearStoreRedis() : memoryStore(),
  };
});

export const sql = (archivo: string) =>
  readFileSync(join(__dirname, '../../database', archivo), 'utf8');

export async function crearApp() {
  if (!process.env.DATABASE_BASEDATOS?.endsWith('_test')) {
    throw new Error('Los tests solo corren contra la base temporal');
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { AppModule } = require('@/app.module');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app: INestApplication = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.init();

  const db = app.get(DataSource);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await db.query(sql('001_init.sql'));
  await db.query(sql('004_cuentas_fr01.sql'));
  return { app, db };
}

export type Cliente = ReturnType<typeof cliente>;

export function cliente(app: INestApplication, id: string, email: string) {
  const token = new JwtService().sign(
    { id, email },
    { secret: process.env.SECRET_JWT, expiresIn: '5m' },
  );
  const con = (method: 'get' | 'post' | 'put' | 'delete', url: string) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${token}`);
  return {
    id,
    email,
    get: (url: string) => con('get', url),
    post: (url: string, body?: object) => con('post', url).send(body),
    put: (url: string, body: object) => con('put', url).send(body),
    delete: (url: string) => con('delete', url),
  };
}

/** Usuario activo con una cuenta (saldo dado) y una categoría de cada tipo. */
export async function crearPersona(
  app: INestApplication,
  db: DataSource,
  saldo = 500,
) {
  const email = `${randomUUID()}@test.local`;
  const usuario = await db.getRepository('UsuarioEntity').save({
    nombre: 'Ana',
    apellido: 'Test',
    email,
    password: 'hash-secreto',
    token: `token-secreto-${randomUUID()}`,
    active: true,
  });
  const cuenta = await crearCuenta(db, usuario.id, saldo);
  const categorias = db.getRepository('CategoriaEntity');
  const egreso = await categorias.save({
    nombre: 'Super',
    tipo: 'Egreso',
    usuario: { id: usuario.id },
  });
  const ingreso = await categorias.save({
    nombre: 'Sueldo',
    tipo: 'Ingreso',
    usuario: { id: usuario.id },
  });
  return {
    ...cliente(app, usuario.id, email),
    cuentaId: cuenta.id as string,
    egresoId: egreso.id as string,
    ingresoId: ingreso.id as string,
  };
}

export async function crearCuenta(
  db: DataSource,
  usuarioId: string,
  saldo: number,
) {
  return db.getRepository('CuentaEntity').save({
    nombre: `Cuenta ${randomUUID()}`,
    moneda: 'ARS',
    saldoInicial: saldo,
    saldo,
    usuario: { id: usuarioId },
  });
}

export async function saldoDe(db: DataSource, cuentaId: string) {
  const cuenta = await db
    .getRepository('CuentaEntity')
    .findOne({ where: { id: cuentaId }, withDeleted: true });
  return Number(cuenta.saldo);
}
