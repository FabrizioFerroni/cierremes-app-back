import { diaEjecucionValido, esFrecuencia, vigenciaValida } from './plantilla';

describe('plantilla (reglas tipadas)', () => {
  describe('esFrecuencia', () => {
    it('acepta solo las frecuencias conocidas', () => {
      expect(esFrecuencia('mensual')).toBe(true);
      expect(esFrecuencia('semanal')).toBe(true);
      expect(esFrecuencia('anual')).toBe(true);
      expect(esFrecuencia('diaria')).toBe(false);
      expect(esFrecuencia(1)).toBe(false);
      expect(esFrecuencia(undefined)).toBe(false);
    });
  });

  describe('diaEjecucionValido(frecuencia, dia, fechaInicio)', () => {
    it('mensual 1..31', () => {
      expect(diaEjecucionValido('mensual', 1, '2027-01-01')).toBe(true);
      expect(diaEjecucionValido('mensual', 31, '2027-01-01')).toBe(true);
      expect(diaEjecucionValido('mensual', 0, '2027-01-01')).toBe(false);
      expect(diaEjecucionValido('mensual', 32, '2027-01-01')).toBe(false);
    });
    it('semanal 1..7', () => {
      expect(diaEjecucionValido('semanal', 7, '2027-01-01')).toBe(true);
      expect(diaEjecucionValido('semanal', 8, '2027-01-01')).toBe(false);
    });
    it('anual: el día de fecha_inicio', () => {
      expect(diaEjecucionValido('anual', 15, '2027-03-15')).toBe(true);
      expect(diaEjecucionValido('anual', 14, '2027-03-15')).toBe(false);
      expect(diaEjecucionValido('anual', 15, undefined)).toBe(false);
      expect(diaEjecucionValido('anual', 30, '2027-02-30')).toBe(false);
    });
    it('un día no entero se rechaza', () => {
      expect(diaEjecucionValido('mensual', 1.5, '2027-01-01')).toBe(false);
    });
  });

  describe('vigenciaValida(inicio, fin)', () => {
    it('sin fin es válida', () => {
      expect(vigenciaValida('2027-01-01', null)).toBe(true);
      expect(vigenciaValida('2027-01-01', undefined)).toBe(true);
    });
    it('fin igual o posterior al inicio', () => {
      expect(vigenciaValida('2027-01-01', '2027-01-01')).toBe(true);
      expect(vigenciaValida('2027-01-02', '2027-01-01')).toBe(false);
    });
    it('un fin que no es fecha real se rechaza', () => {
      expect(vigenciaValida('2027-01-01', '2027-02-30')).toBe(false);
    });
    it('inicio inválido o ausente: lo juzga su propio campo', () => {
      expect(vigenciaValida(undefined, '2027-01-01')).toBe(true);
      expect(vigenciaValida('2027-13-01', '2027-01-01')).toBe(true);
    });
  });
});
