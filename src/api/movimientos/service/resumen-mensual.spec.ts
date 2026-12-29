import {
  calcularResumen,
  periodoDelMes,
  variacionPorcentual,
} from './resumen-mensual';

// FR-04 (issue #37). Pruebas escritas antes del código: el módulo
// resumen-mensual.ts todavía no existe, así que el archivo falla al cargar.
// Contrato propuesto: periodoDelMes, variacionPorcentual y calcularResumen.

describe('FR-04 resumen mensual (unitario)', () => {
  describe('periodoDelMes', () => {
    it('con día de inicio 1, el período va del día 1 al último día del mes', () => {
      expect(periodoDelMes('2026-12')).toEqual({
        desde: '2026-12-01',
        hasta: '2026-12-31',
      });
    });

    it('febrero de año bisiesto termina el 29', () => {
      expect(periodoDelMes('2028-02')).toEqual({
        desde: '2028-02-01',
        hasta: '2028-02-29',
      });
    });

    it('febrero de año no bisiesto termina el 28', () => {
      expect(periodoDelMes('2027-02')).toEqual({
        desde: '2027-02-01',
        hasta: '2027-02-28',
      });
    });
  });

  describe('variacionPorcentual (neto contra el mes anterior)', () => {
    it('de 200 a 300 es +50%', () => {
      expect(variacionPorcentual(300, 200)).toBe(50);
    });

    it('de -100 a -50 es +50%: usa el valor absoluto de la base negativa', () => {
      expect(variacionPorcentual(-50, -100)).toBe(50);
    });

    it('de 300 a -150 es -150%', () => {
      expect(variacionPorcentual(-150, 300)).toBe(-150);
    });

    it('sin base (mes anterior 0) da null, no infinito', () => {
      expect(variacionPorcentual(100, 0)).toBeNull();
    });

    it('redondea a 2 decimales', () => {
      expect(variacionPorcentual(100, 300)).toBe(-66.67);
    });
  });

  describe('calcularResumen', () => {
    const fila = (datos: Record<string, unknown>) => ({
      tipo: 'Egreso',
      estado: 1,
      movimiento: 0,
      transferenciaTipo: null,
      ...datos,
    });

    it('suma pagados por tipo, calcula neto y pendientes', () => {
      const filas = [
        fila({ tipo: 'Ingreso', movimiento: 500 }),
        fila({ tipo: 'Egreso', movimiento: 120 }),
        fila({
          tipo: 'Egreso',
          movimiento: 75,
          transferenciaTipo: 'externa',
        }),
        fila({ tipo: 'Egreso', movimiento: 40, estado: 0 }),
        fila({ tipo: 'Ingreso', movimiento: 60, estado: 0 }),
        fila({
          tipo: 'Ingreso',
          movimiento: 200,
          transferenciaTipo: 'interna',
        }),
        fila({
          tipo: 'Egreso',
          movimiento: 200,
          transferenciaTipo: 'interna',
        }),
      ];

      expect(calcularResumen(filas)).toEqual({
        ingresosPagados: 500,
        egresosPagados: 195,
        neto: 305,
        pendientes: 20,
        ajustes: 0,
      });
    });

    it('sin filas da todos los totales en 0', () => {
      expect(calcularResumen([])).toEqual({
        ingresosPagados: 0,
        egresosPagados: 0,
        neto: 0,
        pendientes: 0,
        ajustes: 0,
      });
    });
  });
});
