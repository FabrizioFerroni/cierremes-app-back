import { parsearCsvResumen } from './csv-resumen.parser';
import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';

// FR-15.4 (issue #74, sub-issue de #41). TDD: falla hasta que Larry implemente.
// Formato CSV: cabecera obligatoria "fecha,comercio,monto" (en cualquier orden y mayúsculas).
// Separador "," o ";" (se detecta en la cabecera). Monto con punto decimal, en ARS.
// Fecha: YYYY-MM-DD o DD/MM/YYYY; se devuelve siempre YYYY-MM-DD.

const aBuffer = (texto: string) => Buffer.from(texto, 'utf8');

describe('FR-15.4 parser CSV del resumen', () => {
  it('lee fecha ISO, comercio y monto de cada línea', () => {
    const csv =
      'fecha,comercio,monto\n2027-01-05,Super Norte,1000\n2027-01-07,Farmacia,250.5\n';

    expect(parsearCsvResumen(aBuffer(csv))).toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
      { fecha: '2027-01-07', comercio: 'Farmacia', monto: 250.5 },
    ]);
  });

  it('normaliza la fecha DD/MM/YYYY a YYYY-MM-DD', () => {
    const csv = 'fecha,comercio,monto\n05/01/2027,Super Norte,1000\n';

    expect(parsearCsvResumen(aBuffer(csv))).toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
    ]);
  });

  it('acepta separador punto y coma y cabecera en otro orden', () => {
    const csv = 'Monto;Fecha;Comercio\n1000;2027-01-05;Super Norte\n';

    expect(parsearCsvResumen(aBuffer(csv))).toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
    ]);
  });

  it('ignora las líneas vacías del final', () => {
    const csv = 'fecha,comercio,monto\n2027-01-05,Super Norte,1000\n\n\n';

    expect(parsearCsvResumen(aBuffer(csv))).toHaveLength(1);
  });

  it('un archivo con solo cabecera no tiene líneas', () => {
    expect(parsearCsvResumen(aBuffer('fecha,comercio,monto\n'))).toEqual([]);
  });

  it('rechaza un archivo sin la columna monto (400)', () => {
    expect(() =>
      parsearCsvResumen(aBuffer('fecha,comercio\n2027-01-05,Super\n')),
    ).toThrow(ArchivoResumenInvalidoError);
  });

  it('rechaza un monto no numérico (400)', () => {
    expect(() =>
      parsearCsvResumen(
        aBuffer('fecha,comercio,monto\n2027-01-05,Super,abc\n'),
      ),
    ).toThrow(ArchivoResumenInvalidoError);
  });

  it('rechaza una fecha inexistente (400)', () => {
    expect(() =>
      parsearCsvResumen(
        aBuffer('fecha,comercio,monto\n2027-13-45,Super,100\n'),
      ),
    ).toThrow(ArchivoResumenInvalidoError);
  });
});
