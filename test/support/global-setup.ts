// El paquete es ESM y sus tipos no se resuelven con moduleResolution "node".
// eslint-disable-next-line @typescript-eslint/no-var-requires
const EmbeddedPostgres = require('embedded-postgres').default;
import { generateKeyPairSync } from 'crypto';
import { mkdtempSync, writeFileSync } from 'fs';
import { createServer } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';

const puertoLibre = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

/** PostgreSQL desechable: nunca se usa la base configurada en el entorno. */
export default async function globalSetup() {
  // TEST_PG_PORT apunta a un PostgreSQL desechable ya levantado en esta máquina
  // (por ejemplo en Docker) con usuario `test` y base `cierremes_test`.
  const externo = process.env.TEST_PG_PORT;
  const port = externo ? Number(externo) : await puertoLibre();
  const password = 'solo-para-tests';
  if (!externo) {
    const pg = new EmbeddedPostgres({
      databaseDir: mkdtempSync(join(tmpdir(), 'cierremes-pg-')),
      port,
      user: 'test',
      password,
      persistent: false,
      onLog: () => undefined,
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('cierremes_test');
    (globalThis as any).__PG__ = pg;
  }

  // Par RSA desechable para el cifrado FR-20; nunca se guarda en el repositorio.
  const clave = 'solo-para-tests';
  const rutaClave = join(
    mkdtempSync(join(tmpdir(), 'cierremes-key-')),
    'private.pem',
  );
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
      cipher: 'aes-256-cbc',
      passphrase: clave,
    },
  });
  writeFileSync(rutaClave, privateKey, { mode: 0o600 });

  Object.assign(process.env, {
    PATH_PRIVATE_KEY: rutaClave,
    PASSWORD_PRIVATE_KEY: clave,
    // Los tests de negocio mandan el cuerpo sin cifrar; los de FR-20 lo cambian.
    ENCRYPTION_ENABLED: 'false',
    NODE_ENV: 'test',
    DATABASE_HOST: '127.0.0.1',
    DATABASE_PORT: String(port),
    DATABASE_USER: 'test',
    DATABASE_PASSWORD: password,
    DATABASE_BASEDATOS: 'cierremes_test',
    SECRET_JWT: 'secreto-de-test',
    SECRET_JWT_REFRESH: 'secreto-de-test-refresh',
    SECRET_JWT_REGISTER: 'secreto-de-test-registro',
    THROTTLE_LIMIT: '100000',
    MAX_PASS_FAILURES: '5',
  });
}
