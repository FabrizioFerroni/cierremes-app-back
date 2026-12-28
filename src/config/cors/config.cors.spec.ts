import { opcionesCors } from './config.cors';

describe('opcionesCors', () => {
  it('expone Retry-After para que el front pueda leerlo en el 423', () => {
    expect(opcionesCors().exposedHeaders).toContain('Retry-After');
  });

  it('sin variables de entorno usa valores por defecto que no rompen el arranque', () => {
    const o = opcionesCors();

    expect(o.methods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'OPTIONS']),
    );
    expect(o.allowedHeaders).toEqual(
      expect.arrayContaining([
        'Content-Type',
        'Authorization',
        'X-Client-Data',
      ]),
    );
  });

  describe('HOST_CREDENTIALS', () => {
    const original = process.env.HOST_CREDENTIALS;
    afterEach(() => {
      if (original === undefined) delete process.env.HOST_CREDENTIALS;
      else process.env.HOST_CREDENTIALS = original;
    });

    it.each([['true'], ['TRUE'], ['  True  ']])(
      '"%s" activa credentials',
      (valor) => {
        process.env.HOST_CREDENTIALS = valor;
        expect(opcionesCors().credentials).toBe(true);
      },
    );

    it.each([['false'], ['0'], ['no'], ['']])(
      '"%s" no activa credentials',
      (valor) => {
        process.env.HOST_CREDENTIALS = valor;
        expect(opcionesCors().credentials).toBe(false);
      },
    );

    it('valor ausente no activa credentials', () => {
      delete process.env.HOST_CREDENTIALS;
      expect(opcionesCors().credentials).toBe(false);
    });
  });
});
