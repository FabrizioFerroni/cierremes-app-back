import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const raiz = process.cwd();

describe('Fines de línea (LF en todos los sistemas)', () => {
  it('.gitattributes fuerza LF y marca los binarios', () => {
    const ruta = join(raiz, '.gitattributes');
    expect(existsSync(ruta)).toBe(true);

    const lineas = readFileSync(ruta, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim());

    expect(lineas).toContain('* text=auto eol=lf');
    for (const ext of ['png', 'jpg', 'ico', 'pdf', 'woff2']) {
      expect(lineas).toContain(`*.${ext} binary`);
    }
  });

  it('.prettierrc declara endOfLine lf', () => {
    const config = JSON.parse(
      readFileSync(join(raiz, '.prettierrc'), 'utf8'),
    ) as { endOfLine?: string };
    expect(config.endOfLine).toBe('lf');
  });

  it('ningún archivo de texto versionado tiene CRLF ni fines mixtos', () => {
    const salida = execSync('git ls-files --eol', {
      cwd: raiz,
      encoding: 'utf8',
    });
    const conCr = salida
      .split('\n')
      .filter((l) => /\b(i|w)\/(crlf|mixed)\b/.test(l));
    expect(conCr).toEqual([]);
  });
});
