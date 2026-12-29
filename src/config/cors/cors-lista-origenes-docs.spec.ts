import * as fs from 'fs';
import * as path from 'path';

// Issue #66: .env.example y README deben explicar que FRONT_HOST acepta varios orígenes.
const raiz = path.resolve(__dirname, '../../..');
const leer = (archivo: string) =>
  fs.readFileSync(path.join(raiz, archivo), 'utf8');

describe('documentación de la lista de orígenes (issue #66)', () => {
  it('.env.example explica en el comentario de FRONT_HOST que se separan por coma', () => {
    const lineas = leer('.env.example').split('\n');
    const i = lineas.findIndex((l) => l.startsWith('FRONT_HOST='));
    expect(i).toBeGreaterThanOrEqual(0);
    const bloque = lineas.slice(Math.max(0, i - 3), i).join('\n');
    expect(bloque).toMatch(/coma/i);
  });

  it('.env.example muestra un ejemplo con varios orígenes separados por coma', () => {
    const linea = leer('.env.example')
      .split('\n')
      .find((l) => l.startsWith('#') && /FRONT_HOST=\S+,\S+/.test(l));
    expect(linea).toBeDefined();
  });

  it('la sección CORS del README describe FRONT_HOST como lista separada por coma', () => {
    const readme = leer('README.md');
    const inicio = readme.search(/^#{2,4} .*CORS/im);
    if (inicio < 0) throw new Error('falta una sección CORS en el README');
    const resto = readme.slice(inicio + 1);
    const fin = resto.search(/^## /m);
    const seccion = fin < 0 ? resto : resto.slice(0, fin);
    const filaFrontHost = seccion
      .split('\n')
      .find((l) => l.includes('`FRONT_HOST`'));
    expect(filaFrontHost).toBeDefined();
    expect(filaFrontHost).toMatch(/coma/i);
  });

  it('el README ya no dice que FRONT_HOST admite un solo origen', () => {
    expect(leer('README.md')).not.toMatch(/FRONT_HOST.*uno solo/i);
  });
});
