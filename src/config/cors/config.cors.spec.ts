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
});
