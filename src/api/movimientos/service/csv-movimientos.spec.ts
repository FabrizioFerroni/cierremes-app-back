import { armarCsv, celdaTexto } from './csv-movimientos';

describe('csv-movimientos', () => {
  it.each(['=1+1', '+5', '-3', '@SUMA(A1)'])('escapa la fórmula %s', (t) => {
    expect(celdaTexto(t)).toBe(`'${t}`);
  });

  it('duplica comillas y entrecomilla comas y saltos de línea (RFC 4180)', () => {
    expect(celdaTexto('a, "b"')).toBe('"a, ""b"""');
    expect(celdaTexto('uno\ndos')).toBe('"uno\ndos"');
  });

  it('vacío para null y undefined', () => {
    expect(celdaTexto(null)).toBe('');
    expect(celdaTexto(undefined)).toBe('');
  });

  it('arma cabecera, fecha ISO, monto con punto y contraparte vacía', () => {
    const csv = armarCsv([
      {
        fecha: '2026-12-01',
        concepto: 'compra',
        movimiento: 1234.5,
        cuenta: 'Banco',
        categoria: 'Super',
        estado: 1,
        contraparte: null,
      },
    ]);
    expect(csv).toBe(
      'fecha,descripción,monto,cuenta,categoría,estado,contraparte\r\n' +
        '2026-12-01,compra,1234.50,Banco,Super,Pagado,\r\n',
    );
  });
});
