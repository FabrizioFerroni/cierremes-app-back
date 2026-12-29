import {
  mesPresupuestoPorDefecto,
  periodoDePresupuesto,
} from './periodo-presupuesto';

// FR-07 + FR-11 (issue #42): el período de un presupuesto sigue el día de inicio de mes del perfil.
// Mismo criterio que AC-04.6: con día D, el período de 'mes' va del día D de ese mes al día anterior al D del mes siguiente.
// Falla hasta que exista src/api/presupuestos/domain/periodo-presupuesto.ts (Larry).

describe('FR-07 presupuestos: periodoDePresupuesto', () => {
  it('con día 5, el presupuesto de noviembre cubre del 5 de nov al 4 de dic', () => {
    expect(periodoDePresupuesto('2026-11-01', 5)).toEqual({
      desde: '2026-11-05',
      hasta: '2026-12-04',
    });
  });

  it('con día 5, el presupuesto de diciembre cubre del 5 de dic al 4 de ene', () => {
    expect(periodoDePresupuesto('2026-12-01', 5)).toEqual({
      desde: '2026-12-05',
      hasta: '2027-01-04',
    });
  });

  it('sin día (o día 1) queda el mes calendario', () => {
    expect(periodoDePresupuesto('2026-12-01', 1)).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
    expect(periodoDePresupuesto('2026-12-01')).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    });
  });

  it('sin mes en la consulta, con día 5 el 3 de dic cae en el presupuesto de noviembre', () => {
    expect(mesPresupuestoPorDefecto('2026-12-03', 5)).toBe('2026-11-01');
  });

  it('sin mes en la consulta, con día 5 el 5 de dic cae en el presupuesto de diciembre', () => {
    expect(mesPresupuestoPorDefecto('2026-12-05', 5)).toBe('2026-12-01');
  });

  it('sin mes en la consulta, sin día o con día 1 queda el mes calendario', () => {
    expect(mesPresupuestoPorDefecto('2026-12-03', 1)).toBe('2026-12-01');
    expect(mesPresupuestoPorDefecto('2026-12-03')).toBe('2026-12-01');
  });
});
