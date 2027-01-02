import { execFileSync } from 'child_process';
import { copyFileSync, existsSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from 'pg';
import { arrancarApp, prepararBase, reiniciarBase } from '../support/app';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { migrar } = require('../../database/migrar');

const REAL = join(__dirname, '../../database');
const raiz = join(__dirname, '../..');

describe('Arranque: verificación de migraciones', () => {
  let client: Client;

  const existe = async (t: string) =>
    (await client.query('SELECT to_regclass($1) AS t', [t])).rows[0].t !== null;

  beforeAll(async () => {
    if (!process.env.DATABASE_BASEDATOS?.endsWith('_test')) {
      throw new Error('Los tests solo corren contra la base temporal');
    }
    client = new Client({
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT) || 5432,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_BASEDATOS,
    });
    await client.connect();
  });
  afterAll(() => client.end());
  beforeEach(() => reiniciarBase());

  it('con la base al día arranca', async () => {
    await prepararBase();
    const app = await arrancarApp();
    await app.close();
  });

  it('con la base sin migrar no arranca y lista los archivos pendientes', async () => {
    await expect(arrancarApp()).rejects.toThrow(
      /Hay 23 migraciones pendientes: 001_init\.sql, 004_cuentas_fr01\.sql, 005_cuentas_borrado_carrera\.sql, 006_categorias_fr02\.sql, 008_movimientos_fr03\.sql, 009_movimientos_transferencias\.sql, 010_fr05_transferencias\.sql, 011_fr06_recurrentes\.sql, 012_fr06_vista_vigentes\.sql, 013_fr07_presupuestos\.sql, 014_fr10_multimoneda\.sql, 015_fr11_perfil_preferencias\.sql, 016_fr11_borrado_cuenta_categorias_sistema\.sql, 017_fr12_configuracion_inicial\.sql, 018_fr12_bloqueo_login\.sql, 019_fr16_ajustes_saldo\.sql, 020_fr16_triggers_por_sentencia\.sql, 021_fr15_tarjetas\.sql, 022_fr15_tarjetas_vistas\.sql, 023_fr15_pagos_tarjeta\.sql, 024_fr15_conciliaciones_resumen\.sql, 025_fr15_notas_credito\.sql, 026_fr15_categoria_nota_credito\.sql\. Ejecutá npm run db:migrate/,
    );
  });

  it('nunca migra solo: tras fallar no hay tablas ni schema_migrations', async () => {
    await expect(arrancarApp()).rejects.toThrow(/migraciones pendientes/);
    expect(await existe('schema_migrations')).toBe(false);
    expect(await existe('cuentas')).toBe(false);
  });

  it('con una sola migración pendiente lo dice en singular', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'arranque-'));
    copyFileSync(join(REAL, '001_init.sql'), join(dir, '001_init.sql'));
    copyFileSync(
      join(REAL, '004_cuentas_fr01.sql'),
      join(dir, '004_cuentas_fr01.sql'),
    );
    copyFileSync(
      join(REAL, '005_cuentas_borrado_carrera.sql'),
      join(dir, '005_cuentas_borrado_carrera.sql'),
    );
    await migrar(client, { dir, log: () => undefined });
    await expect(arrancarApp()).rejects.toThrow(
      /Hay 20 migraciones pendientes: 006_categorias_fr02\.sql, 008_movimientos_fr03\.sql, 009_movimientos_transferencias\.sql, 010_fr05_transferencias\.sql, 011_fr06_recurrentes\.sql, 012_fr06_vista_vigentes\.sql, 013_fr07_presupuestos\.sql, 014_fr10_multimoneda\.sql, 015_fr11_perfil_preferencias\.sql, 016_fr11_borrado_cuenta_categorias_sistema\.sql, 017_fr12_configuracion_inicial\.sql, 018_fr12_bloqueo_login\.sql, 019_fr16_ajustes_saldo\.sql, 020_fr16_triggers_por_sentencia\.sql, 021_fr15_tarjetas\.sql, 022_fr15_tarjetas_vistas\.sql, 023_fr15_pagos_tarjeta\.sql, 024_fr15_conciliaciones_resumen\.sql, 025_fr15_notas_credito\.sql, 026_fr15_categoria_nota_credito\.sql\. Ejecutá npm run db:migrate/,
    );
  });

  it('si un archivo aplicado cambió, no arranca y lo nombra', async () => {
    await prepararBase();
    await client.query(
      "UPDATE schema_migrations SET checksum = 'otro' WHERE nombre = '001_init.sql'",
    );
    await expect(arrancarApp()).rejects.toThrow(/001_init\.sql.*cambi/i);
  });

  it('no hay variable que salte la verificación', async () => {
    process.env.MIGRATIONS_CHECK = 'off';
    process.env.SKIP_MIGRATIONS_CHECK = 'true';
    try {
      await expect(arrancarApp()).rejects.toThrow(/migraciones pendientes/);
    } finally {
      delete process.env.MIGRATIONS_CHECK;
      delete process.env.SKIP_MIGRATIONS_CHECK;
    }
  });

  it('en producción también avisa y no arranca, sin migrar nada', async () => {
    const antes = { ...process.env };
    process.env.NODE_ENV = 'production';
    delete process.env.ENCRYPTION_ENABLED; // en prod el cifrado es obligatorio
    try {
      await expect(arrancarApp()).rejects.toThrow(
        /Hay 23 migraciones pendientes/,
      );
      expect(await existe('schema_migrations')).toBe(false);
    } finally {
      process.env = antes;
    }
  });

  // Solo si ya existe el build (npm run build): comprueba el arranque real.
  const dist = existsSync(join(raiz, 'dist/main.js'));
  (dist ? it : it.skip)(
    'node dist/main sale con error y mensaje claro si hay pendientes',
    () => {
      let salida = '';
      let codigo = 0;
      try {
        execFileSync('node', ['dist/main.js'], {
          cwd: raiz,
          env: { ...process.env, NODE_ENV: 'test' },
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 25000,
        });
      } catch (error) {
        codigo = error.status;
        salida = `${error.stdout}${error.stderr}`;
      }
      expect(codigo).toBe(1);
      expect(salida).toMatch(/Hay 23 migraciones pendientes/);
    },
  );
});
