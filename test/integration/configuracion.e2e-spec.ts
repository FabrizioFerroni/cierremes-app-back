import { readFileSync } from 'fs';
import { join } from 'path';

const leer = (archivo: string) =>
  readFileSync(join(__dirname, '../..', archivo), 'utf8');

/** El compose sin comentarios ni referencias a variables. */
const compose = () =>
  leer('docker-compose.yml')
    .replace(/^\s*#.*$\n/gm, '')
    .replace(/\$?\$\{[^}]*\}/g, '$VAR');

/** Bloque de un servicio de docker-compose.yml (sin parser de YAML). */
const servicio = (nombre: string) =>
  compose().match(new RegExp(`^  ${nombre}:\\n((?:    .*\\n|\\n)*)`, 'm'))?.[1];

describe('Configuración de despliegue', () => {
  it('docker-compose.yml no trae contraseñas escritas', () => {
    expect(compose()).not.toMatch(/PASSWORD\s*[=:]\s*[^\s$]/);
    expect(compose()).not.toMatch(/--requirepass\s+(?!["']?\$)\S/);
  });

  it('la API toma la base del .env y no de valores fijos', () => {
    const api = servicio('api-server');
    expect(api).toContain('env_file:');
    expect(api).not.toMatch(/DATABASE_\w+\s*[=:]/);
  });

  it('el compose no levanta PostgreSQL y Redis es opcional', () => {
    expect(servicio('api-db')).toBeUndefined();
    expect(compose()).not.toContain('image: postgres');
    expect(servicio('cache')).toContain("profiles: ['redis']");
  });

  it.each(['.gitignore', '.dockerignore'])(
    '%s deja afuera los archivos .env salvo el ejemplo',
    (archivo) => {
      const lineas = leer(archivo).split('\n');
      expect(lineas).toEqual(
        expect.arrayContaining(['.env', '.env.*', '!.env.example']),
      );
    },
  );

  it('.env.example solo trae nombres para los secretos', () => {
    const conValor = leer('.env.example')
      .split('\n')
      .filter((l) => /^\w*(PASSWORD|SECRET|TOKEN)\w*=.+/.test(l));
    expect(conValor).toEqual([]);
  });
});
