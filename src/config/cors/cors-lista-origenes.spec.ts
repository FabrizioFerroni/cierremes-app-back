import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { opcionesCors } from './config.cors';

// Issue #66: FRONT_HOST debe aceptar varios orígenes separados por coma y responder
// solo con el origen que coincide, nunca con un valor fijo para cualquier petición.
const permite = (origen: string): Promise<boolean> => {
  const valor: CorsOptions['origin'] = opcionesCors().origin;
  if (typeof valor === 'function') {
    return new Promise((resolve, reject) =>
      valor(origen, (err, permitido) =>
        err ? reject(err) : resolve(permitido === true || permitido === origen),
      ),
    );
  }
  if (Array.isArray(valor)) return Promise.resolve(valor.includes(origen));
  if (typeof valor === 'string') return Promise.resolve(valor === origen);
  if (valor instanceof RegExp) return Promise.resolve(valor.test(origen));
  return Promise.resolve(valor === true);
};

describe('CORS: lista de orígenes (issue #66)', () => {
  const original = process.env.FRONT_HOST;
  afterEach(() => {
    if (original === undefined) delete process.env.FRONT_HOST;
    else process.env.FRONT_HOST = original;
  });

  it('un origen listado en FRONT_HOST se permite', async () => {
    process.env.FRONT_HOST = 'http://localhost:4200';
    await expect(permite('http://localhost:4200')).resolves.toBe(true);
  });

  it('un origen no listado no se permite', async () => {
    process.env.FRONT_HOST = 'http://localhost:4200';
    await expect(permite('http://sitio-no-permitido.test')).resolves.toBe(
      false,
    );
  });

  it('acepta varios orígenes separados por coma', async () => {
    process.env.FRONT_HOST = 'http://localhost:4200,https://app.cierremes.test';
    await expect(permite('http://localhost:4200')).resolves.toBe(true);
    await expect(permite('https://app.cierremes.test')).resolves.toBe(true);
  });

  it('ignora los espacios alrededor de cada origen', async () => {
    process.env.FRONT_HOST =
      ' http://localhost:4200 ,  https://app.cierremes.test ';
    await expect(permite('https://app.cierremes.test')).resolves.toBe(true);
    await expect(permite('http://localhost:4200')).resolves.toBe(true);
  });

  it('un origen que no está en la lista se rechaza aunque la lista tenga varios', async () => {
    process.env.FRONT_HOST = 'http://localhost:4200,https://app.cierremes.test';
    await expect(permite('https://sitio-malo.test')).resolves.toBe(false);
  });

  it('sin FRONT_HOST usa el origen por defecto y rechaza otros', async () => {
    delete process.env.FRONT_HOST;
    await expect(permite('http://localhost:4200')).resolves.toBe(true);
    await expect(permite('https://sitio-malo.test')).resolves.toBe(false);
  });
});
