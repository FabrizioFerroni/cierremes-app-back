import { calcularResumen } from './resumen-mensual';

// FR-15.3: el pago de una tarjeta no es ingreso ni egreso del mes.
describe('calcularResumen con pagos de tarjeta', () => {
  it('ignora los movimientos pago_tarjeta, pagados o pendientes', () => {
    const resumen = calcularResumen([
      { tipo: 'Ingreso', estado: 1, movimiento: 1000 },
      { tipo: 'Egreso', estado: 1, movimiento: 200 },
      { tipo: 'pago_tarjeta', estado: 1, movimiento: 500 },
      { tipo: 'pago_tarjeta', estado: 0, movimiento: 300 },
    ]);
    expect(resumen).toEqual({
      ingresosPagados: 1000,
      egresosPagados: 200,
      neto: 800,
      pendientes: 0,
      ajustes: 0,
    });
  });
});
