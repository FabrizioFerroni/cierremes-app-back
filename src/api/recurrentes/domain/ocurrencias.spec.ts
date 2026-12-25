import { calcularOcurrencias } from './ocurrencias';

// FR-06 (issue #40), nivel unitario: cálculo puro de las fechas de ocurrencia.
// Pruebas escritas antes del código: deben fallar hasta que exista
// calcularOcurrencias(plantilla, desde, hasta) en ./ocurrencias.ts.
// Supuestos de contrato: fechas en 'YYYY-MM-DD'; la lista viene ordenada y
// incluye ambos extremos del rango.

const mensual = (diaEjecucion: number, extra = {}) => ({
  frecuencia: 'mensual' as const,
  diaEjecucion,
  fechaInicio: '2027-01-01',
  fechaFin: null,
  ...extra,
});

describe('FR-06 calcularOcurrencias (unitario)', () => {
  it('AC-06.1: una plantilla mensual del día 5 tiene exactamente una ocurrencia por mes', () => {
    expect(calcularOcurrencias(mensual(5), '2027-01-01', '2027-03-31')).toEqual(
      ['2027-01-05', '2027-02-05', '2027-03-05'],
    );
  });

  it('AC-06.5: el día 31 en febrero cae en el último día del mes', () => {
    expect(
      calcularOcurrencias(mensual(31), '2027-02-01', '2027-02-28'),
    ).toEqual(['2027-02-28']);
  });

  it('AC-06.5: el día 31 en abril cae el 30, y el 31 en febrero bisiesto cae el 29', () => {
    expect(
      calcularOcurrencias(mensual(31), '2028-02-01', '2028-02-29'),
    ).toEqual(['2028-02-29']);
    expect(
      calcularOcurrencias(mensual(31), '2027-04-01', '2027-04-30'),
    ).toEqual(['2027-04-30']);
  });

  it('AC-06.8: semanal con día 3 ISO (miércoles) genera cada 7 días desde el primer miércoles', () => {
    expect(
      calcularOcurrencias(
        {
          frecuencia: 'semanal',
          diaEjecucion: 3,
          fechaInicio: '2027-01-01',
          fechaFin: null,
        },
        '2027-01-01',
        '2027-01-20',
      ),
    ).toEqual(['2027-01-06', '2027-01-13', '2027-01-20']);
  });

  it('AC-06.8: anual con inicio el 29/02 de año bisiesto genera el 28/02 en años no bisiestos', () => {
    const anual = {
      frecuencia: 'anual' as const,
      diaEjecucion: 29,
      fechaInicio: '2028-02-29',
      fechaFin: null,
    };
    expect(calcularOcurrencias(anual, '2028-02-29', '2028-02-29')).toEqual([
      '2028-02-29',
    ]);
    expect(calcularOcurrencias(anual, '2029-01-01', '2029-03-31')).toEqual([
      '2029-02-28',
    ]);
  });

  it('AC-06.8: anual con inicio el 29/02 genera el 29/02 en el siguiente año bisiesto', () => {
    const anual = {
      frecuencia: 'anual' as const,
      diaEjecucion: 29,
      fechaInicio: '2028-02-29',
      fechaFin: null,
    };
    expect(calcularOcurrencias(anual, '2032-01-01', '2032-03-31')).toEqual([
      '2032-02-29',
    ]);
  });

  it('AC-06.6 (vigencia): no genera ocurrencias después de fecha_fin', () => {
    expect(
      calcularOcurrencias(
        mensual(5, { fechaFin: '2027-02-10' }),
        '2027-01-01',
        '2027-12-31',
      ),
    ).toEqual(['2027-01-05', '2027-02-05']);
  });

  it('AC-06.6 (vigencia): no genera ocurrencias antes de fecha_inicio', () => {
    expect(
      calcularOcurrencias(
        mensual(5, { fechaInicio: '2027-01-10' }),
        '2027-01-01',
        '2027-02-28',
      ),
    ).toEqual(['2027-02-05']);
  });

  it('devuelve lista vacía cuando el rango es inverso', () => {
    expect(calcularOcurrencias(mensual(5), '2027-03-31', '2027-01-01')).toEqual(
      [],
    );
  });
});
