import { execFileSync } from 'child_process';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from 'pg';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { migrar, registrar, checksum } = require('../../database/migrar');

const REAL = join(__dirname, '../../database');
const AL_DIA = 'Base al día, sin migraciones pendientes';

describe('Registro de migraciones (db:migrate)', () => {
  let client: Client;
  let mensajes: string[];
  const log = (m: string) => mensajes.push(m);

  const carpeta = (archivos: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'migraciones-'));
    for (const [nombre, contenido] of Object.entries(archivos)) {
      writeFileSync(join(dir, nombre), contenido);
    }
    return dir;
  };
  const tabla = (n: string) => `CREATE TABLE ${n} (id int);`;
  const registro = async () =>
    (
      await client.query(
        'SELECT nombre, aplicada_en, checksum FROM schema_migrations ORDER BY nombre',
      )
    ).rows;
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
  beforeEach(async () => {
    mensajes = [];
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  });

  it('crea schema_migrations sola y aplica en orden los archivos reales', async () => {
    const res = await migrar(client, { dir: REAL, log });
    // La 021 ya deja las vistas de la 022: se registra sin volver a correrla.
    expect(res.registradas).toEqual(['022_fr15_tarjetas_vistas.sql']);
    expect(res.aplicadas).toEqual([
      '001_init.sql',
      '004_cuentas_fr01.sql',
      '005_cuentas_borrado_carrera.sql',
      '006_categorias_fr02.sql',
      '008_movimientos_fr03.sql',
      '009_movimientos_transferencias.sql',
      '010_fr05_transferencias.sql',
      '011_fr06_recurrentes.sql',
      '012_fr06_vista_vigentes.sql',
      '013_fr07_presupuestos.sql',
      '014_fr10_multimoneda.sql',
      '015_fr11_perfil_preferencias.sql',
      '016_fr11_borrado_cuenta_categorias_sistema.sql',
      '017_fr12_configuracion_inicial.sql',
      '018_fr12_bloqueo_login.sql',
      '019_fr16_ajustes_saldo.sql',
      '020_fr16_triggers_por_sentencia.sql',
      '021_fr15_tarjetas.sql',
      '023_fr15_pagos_tarjeta.sql',
      '024_fr15_conciliaciones_resumen.sql',
      '025_fr15_notas_credito.sql',
      '026_fr15_categoria_nota_credito.sql',
    ]);
    const filas = await registro();
    expect(filas.map((f) => f.nombre)).toEqual([
      '001_init.sql',
      '004_cuentas_fr01.sql',
      '005_cuentas_borrado_carrera.sql',
      '006_categorias_fr02.sql',
      '008_movimientos_fr03.sql',
      '009_movimientos_transferencias.sql',
      '010_fr05_transferencias.sql',
      '011_fr06_recurrentes.sql',
      '012_fr06_vista_vigentes.sql',
      '013_fr07_presupuestos.sql',
      '014_fr10_multimoneda.sql',
      '015_fr11_perfil_preferencias.sql',
      '016_fr11_borrado_cuenta_categorias_sistema.sql',
      '017_fr12_configuracion_inicial.sql',
      '018_fr12_bloqueo_login.sql',
      '019_fr16_ajustes_saldo.sql',
      '020_fr16_triggers_por_sentencia.sql',
      '021_fr15_tarjetas.sql',
      '022_fr15_tarjetas_vistas.sql',
      '023_fr15_pagos_tarjeta.sql',
      '024_fr15_conciliaciones_resumen.sql',
      '025_fr15_notas_credito.sql',
      '026_fr15_categoria_nota_credito.sql',
    ]);
    for (const f of filas) {
      expect(f.checksum).toMatch(/^[0-9a-f]{64}$/);
      expect(f.aplicada_en).toBeInstanceOf(Date);
    }
    expect(await existe('cuentas')).toBe(true);
  });

  it('021 conserva el checksum registrado en la base de Fabrizio', async () => {
    await migrar(client, { dir: REAL, log });
    const o21 = (await registro()).find(
      (f) => f.nombre === '021_fr15_tarjetas.sql',
    );
    expect(o21?.checksum).toBe(
      '9912284d120d0cc7cce36da75ad67bb236846e1a3db3feee729e3f1eef5ab41a',
    );
  });

  it('011 conserva su checksum y 012 crea la vista de recurrentes vigentes', async () => {
    await migrar(client, { dir: REAL, log });
    const o11 = (await registro()).find(
      (f) => f.nombre === '011_fr06_recurrentes.sql',
    );
    expect(String(o11?.checksum).startsWith('11348f36af13d5fa')).toBe(true);
    const vistas = await client.query(
      `SELECT
\tVI.table_name
FROM information_schema.views AS VI
WHERE VI.table_schema = 'public'
\tAND VI.table_name = 'vw_recurrentes_vigentes'`,
    );
    expect(vistas.rows).toHaveLength(1);
  });

  it('con todo aplicado dice que la base está al día y no hace nada', async () => {
    await migrar(client, { dir: REAL, log });
    mensajes = [];
    const res = await migrar(client, { dir: REAL, log });
    expect(res.aplicadas).toEqual([]);
    expect(mensajes).toContain(AL_DIA);
    expect(await registro()).toHaveLength(23);
  });

  it('aplica solo los que faltan y en orden de nombre', async () => {
    const dir = carpeta({ '001_a.sql': tabla('a') });
    await migrar(client, { dir, log });
    writeFileSync(join(dir, '003_c.sql'), tabla('c'));
    writeFileSync(join(dir, '002_b.sql'), tabla('b'));
    const res = await migrar(client, { dir, log });
    expect(res.aplicadas).toEqual(['002_b.sql', '003_c.sql']);
  });

  it('ignora scripts que no son migraciones (verificación, seeds)', async () => {
    const dir = carpeta({
      '001_a.sql': tabla('a'),
      '003_verificacion.sql': 'SELECT * FROM no_existe;',
      'notas.sql': 'SELECT * FROM no_existe;',
    });
    mkdirSync(join(dir, 'seeds'));
    writeFileSync(join(dir, 'seeds', '002_seed.sql'), 'SELECT 1/0;');
    const res = await migrar(client, { dir, log });
    expect(res.aplicadas).toEqual(['001_a.sql']);
  });

  it('si un archivo aplicado cambió, se detiene y no aplica nada más', async () => {
    const dir = carpeta({ '001_a.sql': tabla('a') });
    await migrar(client, { dir, log });
    writeFileSync(join(dir, '001_a.sql'), `${tabla('a')} -- editado`);
    writeFileSync(join(dir, '002_b.sql'), tabla('b'));
    await expect(migrar(client, { dir, log })).rejects.toThrow(
      /001_a\.sql.*cambi/i,
    );
    expect(await existe('b')).toBe(false);
    expect(await registro()).toHaveLength(1);
  });

  it('el checksum no depende de CRLF o LF', () => {
    expect(checksum('a\r\nb\r\n')).toBe(checksum('a\nb\n'));
    expect(checksum('a')).not.toBe(checksum('b'));
  });

  it('una migración que falla no se registra ni deja cambios a medias', async () => {
    const dir = carpeta({
      '001_a.sql': tabla('a'),
      '002_mala.sql': `${tabla('parcial')} SELECT 1/0;`,
      '003_c.sql': tabla('c'),
    });
    await expect(migrar(client, { dir, log })).rejects.toThrow(/002_mala\.sql/);
    expect((await registro()).map((f) => f.nombre)).toEqual(['001_a.sql']);
    expect(await existe('parcial')).toBe(false);
    expect(await existe('c')).toBe(false);
  });

  describe('base donde la migración ya se aplicó a mano', () => {
    const leer = (n: string) =>
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('fs').readFileSync(join(REAL, n), 'utf8');

    it('001 y 004 aplicadas a mano: se registran sin volver a correrlas', async () => {
      await client.query(leer('001_init.sql'));
      await client.query(leer('004_cuentas_fr01.sql'));
      const res = await migrar(client, { dir: REAL, log });
      expect(res.aplicadas).toEqual([
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
        '008_movimientos_fr03.sql',
        '009_movimientos_transferencias.sql',
        '010_fr05_transferencias.sql',
        '011_fr06_recurrentes.sql',
        '012_fr06_vista_vigentes.sql',
        '013_fr07_presupuestos.sql',
        '014_fr10_multimoneda.sql',
        '015_fr11_perfil_preferencias.sql',
        '016_fr11_borrado_cuenta_categorias_sistema.sql',
        '017_fr12_configuracion_inicial.sql',
        '018_fr12_bloqueo_login.sql',
        '019_fr16_ajustes_saldo.sql',
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
      expect(res.registradas).toEqual([
        '001_init.sql',
        '004_cuentas_fr01.sql',
        '022_fr15_tarjetas_vistas.sql',
      ]);
      expect((await registro()).map((f) => f.nombre)).toEqual([
        '001_init.sql',
        '004_cuentas_fr01.sql',
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
        '008_movimientos_fr03.sql',
        '009_movimientos_transferencias.sql',
        '010_fr05_transferencias.sql',
        '011_fr06_recurrentes.sql',
        '012_fr06_vista_vigentes.sql',
        '013_fr07_presupuestos.sql',
        '014_fr10_multimoneda.sql',
        '015_fr11_perfil_preferencias.sql',
        '016_fr11_borrado_cuenta_categorias_sistema.sql',
        '017_fr12_configuracion_inicial.sql',
        '018_fr12_bloqueo_login.sql',
        '019_fr16_ajustes_saldo.sql',
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '022_fr15_tarjetas_vistas.sql',
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
      mensajes = [];
      await migrar(client, { dir: REAL, log });
      expect(mensajes).toContain(AL_DIA);
    });

    it('001, 004, 005, 006, 008, 009, 010, 011, 012, 013, 014, 015, 016, 017, 018, 019 y 020 aplicadas a mano: se registran todas', async () => {
      await client.query(leer('001_init.sql'));
      await client.query(leer('004_cuentas_fr01.sql'));
      await client.query(leer('005_cuentas_borrado_carrera.sql'));
      await client.query(leer('006_categorias_fr02.sql'));
      await client.query(leer('008_movimientos_fr03.sql'));
      await client.query(leer('009_movimientos_transferencias.sql'));
      await client.query(leer('010_fr05_transferencias.sql'));
      await client.query(leer('011_fr06_recurrentes.sql'));
      await client.query(leer('012_fr06_vista_vigentes.sql'));
      await client.query(leer('013_fr07_presupuestos.sql'));
      await client.query(leer('014_fr10_multimoneda.sql'));
      await client.query(leer('015_fr11_perfil_preferencias.sql'));
      await client.query(
        leer('016_fr11_borrado_cuenta_categorias_sistema.sql'),
      );
      await client.query(leer('017_fr12_configuracion_inicial.sql'));
      await client.query(leer('018_fr12_bloqueo_login.sql'));
      await client.query(leer('019_fr16_ajustes_saldo.sql'));
      await client.query(leer('020_fr16_triggers_por_sentencia.sql'));
      await client.query(leer('021_fr15_tarjetas.sql'));
      await client.query(leer('022_fr15_tarjetas_vistas.sql'));
      const res = await migrar(client, { dir: REAL, log });
      expect(res.aplicadas).toEqual([
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
      expect(res.registradas).toEqual([
        '001_init.sql',
        '004_cuentas_fr01.sql',
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
        '008_movimientos_fr03.sql',
        '009_movimientos_transferencias.sql',
        '010_fr05_transferencias.sql',
        '011_fr06_recurrentes.sql',
        '012_fr06_vista_vigentes.sql',
        '013_fr07_presupuestos.sql',
        '014_fr10_multimoneda.sql',
        '015_fr11_perfil_preferencias.sql',
        '016_fr11_borrado_cuenta_categorias_sistema.sql',
        '017_fr12_configuracion_inicial.sql',
        '018_fr12_bloqueo_login.sql',
        '019_fr16_ajustes_saldo.sql',
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '022_fr15_tarjetas_vistas.sql',
      ]);
    });

    it('hasta la 011 aplicadas a mano: registra todas y aplica 012, 013, 014, 015, 016, 017, 018, 019, 020, 021 y 022', async () => {
      for (const n of [
        '001_init.sql',
        '004_cuentas_fr01.sql',
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
        '008_movimientos_fr03.sql',
        '009_movimientos_transferencias.sql',
        '010_fr05_transferencias.sql',
        '011_fr06_recurrentes.sql',
      ]) {
        await client.query(leer(n));
      }
      const res = await migrar(client, { dir: REAL, log });
      expect(res.registradas).toHaveLength(9);
      expect(res.aplicadas).toEqual([
        '012_fr06_vista_vigentes.sql',
        '013_fr07_presupuestos.sql',
        '014_fr10_multimoneda.sql',
        '015_fr11_perfil_preferencias.sql',
        '016_fr11_borrado_cuenta_categorias_sistema.sql',
        '017_fr12_configuracion_inicial.sql',
        '018_fr12_bloqueo_login.sql',
        '019_fr16_ajustes_saldo.sql',
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
    });

    it('solo la 001 a mano: registra la 001 y aplica la 004', async () => {
      await client.query(leer('001_init.sql'));
      const res = await migrar(client, { dir: REAL, log });
      expect(res.registradas).toEqual([
        '001_init.sql',
        '022_fr15_tarjetas_vistas.sql',
      ]);
      expect(res.aplicadas).toEqual([
        '004_cuentas_fr01.sql',
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
        '008_movimientos_fr03.sql',
        '009_movimientos_transferencias.sql',
        '010_fr05_transferencias.sql',
        '011_fr06_recurrentes.sql',
        '012_fr06_vista_vigentes.sql',
        '013_fr07_presupuestos.sql',
        '014_fr10_multimoneda.sql',
        '015_fr11_perfil_preferencias.sql',
        '016_fr11_borrado_cuenta_categorias_sistema.sql',
        '017_fr12_configuracion_inicial.sql',
        '018_fr12_bloqueo_login.sql',
        '019_fr16_ajustes_saldo.sql',
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
    });
  });

  describe('020 sobre una base con 019 ya aplicada', () => {
    const hasta019 = [
      '001_init.sql',
      '004_cuentas_fr01.sql',
      '005_cuentas_borrado_carrera.sql',
      '006_categorias_fr02.sql',
      '008_movimientos_fr03.sql',
      '009_movimientos_transferencias.sql',
      '010_fr05_transferencias.sql',
      '011_fr06_recurrentes.sql',
      '012_fr06_vista_vigentes.sql',
      '013_fr07_presupuestos.sql',
      '014_fr10_multimoneda.sql',
      '015_fr11_perfil_preferencias.sql',
      '016_fr11_borrado_cuenta_categorias_sistema.sql',
      '017_fr12_configuracion_inicial.sql',
      '018_fr12_bloqueo_login.sql',
      '019_fr16_ajustes_saldo.sql',
    ];

    it('aplica 020 y conserva el checksum de 019 registrado', async () => {
      for (const n of hasta019) {
        await client.query(readFileSync(join(REAL, n), 'utf8'));
        await registrar(client, { dir: REAL, archivo: n, log });
      }
      const res = await migrar(client, { dir: REAL, log });
      expect(res.aplicadas).toEqual([
        '020_fr16_triggers_por_sentencia.sql',
        '021_fr15_tarjetas.sql',
        '023_fr15_pagos_tarjeta.sql',
        '024_fr15_conciliaciones_resumen.sql',
        '025_fr15_notas_credito.sql',
        '026_fr15_categoria_nota_credito.sql',
      ]);
      expect(res.registradas).toEqual(['022_fr15_tarjetas_vistas.sql']);
      expect(await registro()).toHaveLength(23);
      const f = (await registro()).find(
        (x) => x.nombre === '019_fr16_ajustes_saldo.sql',
      );
      expect(f?.checksum).toBe(
        checksum(
          readFileSync(join(REAL, '019_fr16_ajustes_saldo.sql'), 'utf8'),
        ),
      );
      mensajes = [];
      await migrar(client, { dir: REAL, log });
      expect(mensajes).toContain(AL_DIA);
    });

    it('020 aplicada a medias falla y nombra lo que falta', async () => {
      for (const n of hasta019) {
        await client.query(readFileSync(join(REAL, n), 'utf8'));
        await registrar(client, { dir: REAL, archivo: n, log });
      }
      await client.query(
        readFileSync(join(REAL, '020_fr16_triggers_por_sentencia.sql'), 'utf8'),
      );
      await client.query(
        'DROP TRIGGER trg_movimientos_saldo_ins ON movimientos',
      );
      await expect(migrar(client, { dir: REAL, log })).rejects.toThrow(
        /020_fr16_triggers_por_sentencia\.sql.*a medias.*trg_movimientos_saldo_ins/,
      );
      expect((await registro()).map((f) => f.nombre)).not.toContain(
        '020_fr16_triggers_por_sentencia.sql',
      );
    });
  });

  describe('006 aplicada a medias', () => {
    const aMano = async (rotura: string) => {
      for (const n of [
        '001_init.sql',
        '004_cuentas_fr01.sql',
        '005_cuentas_borrado_carrera.sql',
        '006_categorias_fr02.sql',
      ]) {
        await client.query(readFileSync(join(REAL, n), 'utf8'));
      }
      await client.query(rotura);
    };

    it.each([
      ['trg_categorias_tipo_con_movimientos', 'categorias'],
      ['trg_categorias_no_borrar_con_movimientos', 'categorias'],
      ['trg_categorias_no_eliminar_con_movimientos', 'categorias'],
      ['trg_categorias_jerarquia', 'categorias'],
      ['trg_movimientos_categoria_valida', 'movimientos'],
    ])('sin el trigger %s falla y lo nombra', async (trigger, enTabla) => {
      await aMano(`DROP TRIGGER ${trigger} ON ${enTabla}`);
      await expect(migrar(client, { dir: REAL, log })).rejects.toThrow(
        new RegExp(`006_categorias_fr02\\.sql.*a medias.*${trigger}`),
      );
      expect((await registro()).map((f) => f.nombre)).not.toContain(
        '006_categorias_fr02.sql',
      );
    });

    it('un trigger deshabilitado cuenta como faltante', async () => {
      await aMano(
        'ALTER TABLE categorias DISABLE TRIGGER trg_categorias_jerarquia',
      );
      await expect(migrar(client, { dir: REAL, log })).rejects.toThrow(
        /trg_categorias_jerarquia/,
      );
    });

    it('sin la función de categorías por defecto falla y la nombra', async () => {
      await aMano('DROP FUNCTION crear_categorias_por_defecto(uuid)');
      await expect(migrar(client, { dir: REAL, log })).rejects.toThrow(
        /crear_categorias_por_defecto/,
      );
    });
  });

  it('registrar() anota un archivo sin ejecutarlo', async () => {
    const dir = carpeta({ '001_a.sql': 'SELECT 1/0;' });
    await registrar(client, { dir, archivo: '001_a.sql', log });
    const filas = await registro();
    expect(filas).toHaveLength(1);
    expect(filas[0].checksum).toBe(checksum('SELECT 1/0;'));
    await expect(
      registrar(client, { dir, archivo: '009_no.sql', log }),
    ).rejects.toThrow(/009_no\.sql/);
  });

  describe('comando db:migrate', () => {
    const correr = (...args: string[]) =>
      execFileSync('node', ['database/migrar.js', ...args], {
        cwd: join(__dirname, '../..'),
        env: { ...process.env, NODE_ENV: 'test' },
        encoding: 'utf8',
      });

    it('aplica y luego informa que la base está al día', () => {
      expect(correr()).toContain('Aplicada: 001_init.sql');
      expect(correr()).toContain(AL_DIA);
    });

    it('sin NODE_ENV falla pidiendo definirlo', () => {
      const { NODE_ENV: _omitido, ...sinEntorno } = process.env;
      expect(() =>
        execFileSync('node', ['database/migrar.js'], {
          cwd: join(__dirname, '../..'),
          env: sinEntorno,
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      ).toThrow(/NODE_ENV no está definido/);
    });

    it('los scripts db:* de Linux definen NODE_ENV y TZ como start:dev', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { scripts } = require('../../package.json');
      const linux = Object.keys(scripts).filter(
        (n) => n.startsWith('db:') && !n.endsWith(':w'),
      );
      expect(linux.length).toBeGreaterThan(0);
      for (const nombre of linux) {
        expect(scripts[nombre]).toMatch(
          /^NODE_ENV=development TZ=America\/Argentina\/Cordoba node /,
        );
        // Mismo comando que la variante de Windows, sin cross-env.
        expect(scripts[`${nombre}:w`]).toBe(
          scripts[nombre].replace(/^/, 'cross-env '),
        );
      }
    });

    it('db:esquema ya no existe; el esquema se aplica solo con db:migrate', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { scripts } = require('../../package.json');
      expect(scripts['db:esquema']).toBeUndefined();
      expect(scripts['db:esquema:w']).toBeUndefined();
      expect(scripts['db:migrate']).toBeDefined();
      expect(scripts['db:seeds']).toBeDefined();
      expect(() =>
        execFileSync('node', ['database/seed.js', 'esquema'], {
          cwd: join(__dirname, '../..'),
          env: { ...process.env, NODE_ENV: 'test' },
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      ).toThrow(/Indicar "seeds"/);
    });

    it('los seeds se cargan con database/seed.js y aplicar.js ya no existe', () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { scripts } = require('../../package.json');
      expect(scripts['db:seeds']).toMatch(/node database\/seed\.js seeds$/);
      expect(scripts['db:seeds:w']).toMatch(/node database\/seed\.js seeds$/);
      expect(existsSync(join(__dirname, '../../database/aplicar.js'))).toBe(
        false,
      );
    });

    it('se niega a correr en producción', () => {
      expect(() =>
        execFileSync('node', ['database/migrar.js'], {
          cwd: join(__dirname, '../..'),
          env: { ...process.env, NODE_ENV: 'production' },
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      ).toThrow(/Producción/);
    });
  });
});
