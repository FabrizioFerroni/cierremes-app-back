import { periodoDelMes } from './resumen-mensual';

// FR-04 AC-04.6 (issue #37). Pruebas escritas antes del código.
// Regla (requisitos-finanzas.md, FR-04): con día de inicio D distinto de 1, el
// "mes" va del día D del mes AAAA-MM-1 al día anterior al día D del mes
// siguiente. Ejemplo del AC: inicio el 5, un movimiento del 4 de diciembre
// pertenece al período "5 nov – 4 dic". Sin día (o con 1), es el mes calendario.
// Hoy periodoDelMes no recibe día, por eso estas pruebas fallan.
// Se usa un cast para que el archivo compile y falle por la regla, no por tipos.
const periodoConDia = periodoDelMes as unknown as (
  mes: string,
  diaInicio?: number,
) => { desde: string; hasta: string };

describe('FR-04 AC-04.6 período con día de inicio de mes (unitario)', () => {
  it('con inicio el día 5, el mes 2026-12 va del 5 de noviembre al 4 de diciembre', () => {
    expect(periodoConDia('2026-12', 5)).toEqual({
      desde: '2026-11-05',
      hasta: '2026-12-04',
    });
  });

  it('con inicio el día 5, el 4 de diciembre cae en el período "5 nov – 4 dic" y el 5 no', () => {
    const p = periodoConDia('2026-12', 5);
    expect('2026-12-04' >= p.desde && '2026-12-04' <= p.hasta).toBe(true);
    expect('2026-12-05' >= p.desde && '2026-12-05' <= p.hasta).toBe(false);
  });

  it('con inicio el día 5, el mes 2027-01 va del 5 de diciembre al 4 de enero', () => {
    expect(periodoConDia('2027-01', 5)).toEqual({
      desde: '2026-12-05',
      hasta: '2027-01-04',
    });
  });

  it('con inicio el 28 en un mes de febrero, el período cruza bien el cambio de año y de mes corto', () => {
    expect(periodoConDia('2027-03', 28)).toEqual({
      desde: '2027-02-28',
      hasta: '2027-03-27',
    });
  });

  it('sin día de inicio (o con 1), queda el mes calendario', () => {
    expect(periodoConDia('2026-12')).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
    expect(periodoConDia('2026-12', 1)).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
  });
});
