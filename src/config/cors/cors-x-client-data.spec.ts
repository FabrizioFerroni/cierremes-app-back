import { opcionesCors } from './config.cors';

// Issue #30: X-Client-Data debe seguir permitido aunque HOST_ALLOWED_HEADERS no lo incluya.
describe('opcionesCors con X-Client-Data (issue #30)', () => {
  const original = process.env.HOST_ALLOWED_HEADERS;
  afterEach(() => {
    if (original === undefined) delete process.env.HOST_ALLOWED_HEADERS;
    else process.env.HOST_ALLOWED_HEADERS = original;
  });

  it('HOST_ALLOWED_HEADERS sin X-Client-Data no la deja fuera de las cabeceras permitidas', () => {
    process.env.HOST_ALLOWED_HEADERS = 'Content-Type,Authorization';
    expect(opcionesCors().allowedHeaders).toEqual(
      expect.arrayContaining(['X-Client-Data']),
    );
  });

  it('HOST_ALLOWED_HEADERS con X-Client-Data en otra capitalización también la permite', () => {
    process.env.HOST_ALLOWED_HEADERS = 'Content-Type, x-client-data';
    const permitidas = opcionesCors().allowedHeaders as string[];
    expect(permitidas.map((h) => h.toLowerCase())).toContain('x-client-data');
  });
});
