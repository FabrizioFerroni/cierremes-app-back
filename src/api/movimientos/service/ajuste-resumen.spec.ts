import { calcularResumen, FilaResumen } from './resumen-mensual';

// FR-16 (issue #39): el resumen mensual muestra los ajustes en un campo aparte,
// sin sumarlos a ingresos, egresos ni neto. Escritas antes del código.
// Fila de ajuste: tipo "Ajuste", con dirección; importe positivo.

const ingreso = {
  tipo: 'Ingreso',
  estado: 1,
  movimiento: 300,
  transferenciaTipo: null,
};
const egreso = {
  tipo: 'Egreso',
  estado: 1,
  movimiento: 100,
  transferenciaTipo: null,
};
const ajuste = (
  direccion: 'aumentar' | 'disminuir',
  importe: number,
  estado = 1,
) =>
  ({
    tipo: 'Ajuste',
    estado,
    movimiento: importe,
    transferenciaTipo: null,
    direccion,
  }) as FilaResumen;

describe('calcularResumen con ajustes (FR-16)', () => {
  it('AC-16.2: un ajuste pagado no cambia ingresos, egresos ni neto', () => {
    const r = calcularResumen([ingreso as FilaResumen, egreso as FilaResumen]);
    const conAjuste = calcularResumen([
      ingreso as FilaResumen,
      egreso as FilaResumen,
      ajuste('disminuir', 50),
    ]);
    expect(conAjuste.ingresosPagados).toBe(r.ingresosPagados);
    expect(conAjuste.egresosPagados).toBe(r.egresosPagados);
    expect(conAjuste.neto).toBe(r.neto);
  });

  it('AC-16.3: una disminución aparece como ajustes negativo en su campo', () => {
    expect(calcularResumen([ajuste('disminuir', 50)])).toEqual({
      ingresosPagados: 0,
      egresosPagados: 0,
      neto: 0,
      pendientes: 0,
      ajustes: -50,
    });
  });

  it('una suma aparece como ajustes positivo', () => {
    expect(calcularResumen([ajuste('aumentar', 25)])).toEqual(
      expect.objectContaining({ ajustes: 25 }),
    );
  });

  it('AC-16.3: los ajustes del mes se suman con su signo y no mezclan egresos', () => {
    const r = calcularResumen([
      ingreso as FilaResumen,
      egreso as FilaResumen,
      ajuste('disminuir', 50),
      ajuste('aumentar', 25),
    ]);
    expect(r).toEqual({
      ingresosPagados: 300,
      egresosPagados: 100,
      neto: 200,
      pendientes: 0,
      ajustes: -25,
    });
  });

  it('un ajuste no pagado no se cuenta en pendientes ni en ajustes', () => {
    expect(calcularResumen([ajuste('disminuir', 50, 0)])).toEqual({
      ingresosPagados: 0,
      egresosPagados: 0,
      neto: 0,
      pendientes: 0,
      ajustes: 0,
    });
  });
});
