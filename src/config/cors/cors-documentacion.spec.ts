import * as fs from 'fs';
import * as path from 'path';

// Issue #30: variables de CORS documentadas en .env.example y sección CORS en el README.
const raiz = path.resolve(__dirname, '../../..');
const leer = (archivo: string) =>
  fs.readFileSync(path.join(raiz, archivo), 'utf8');

describe('documentación de CORS (issue #30)', () => {
  const valorDe = (env: string, clave: string): string | undefined => {
    const linea = env.split('\n').find((l) => l.startsWith(`${clave}=`));
    return linea === undefined ? undefined : linea.slice(clave.length + 1);
  };

  it.each([
    'HOST_ALLOWED_HEADERS',
    'HOST_METHODS',
    'FRONT_HOST',
    'HOST_CREDENTIALS',
  ])('.env.example define %s', (clave) => {
    expect(valorDe(leer('.env.example'), clave)).toBeDefined();
  });

  it.each([
    'HOST_ALLOWED_HEADERS',
    'HOST_METHODS',
    'FRONT_HOST',
    'HOST_CREDENTIALS',
  ])(
    '.env.example deja %s sin credenciales (vacío, cabeceras, métodos, URL o true/false)',
    (clave) => {
      const valor = valorDe(leer('.env.example'), clave);
      expect(valor).toBeDefined();
      expect(valor).toMatch(
        /^$|^[A-Za-z-]+(,\s*[A-Za-z-]+)*$|^https?:\/\/[^\s]+$|^(true|false)$/,
      );
    },
  );

  it('el README tiene una sección CORS que menciona X-Client-Data', () => {
    const readme = leer('README.md');
    const inicio = readme.search(/^#{2,4} .*CORS/im);
    if (inicio < 0) throw new Error('falta una sección CORS en el README');
    const resto = readme.slice(inicio + 1);
    const fin = resto.search(/^## /m);
    const seccion = fin < 0 ? resto : resto.slice(0, fin);
    expect(seccion).toMatch(/X-Client-Data/);
  });
});
