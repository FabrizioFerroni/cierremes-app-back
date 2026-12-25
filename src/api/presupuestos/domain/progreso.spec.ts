import {
  calcularProgreso,
  umbralParaCopia,
  validarMesPresupuesto,
} from '@/api/presupuestos/domain/progreso';

// FR-07 Presupuestos (issue #42), nivel unitario: reglas puras de progreso.
// Escritas antes del código: fallan hasta que exista ./progreso.ts.
// Reglas del owner: excedido solo con gasto MAYOR a 100%; 100% exacto queda
// cerca_del_limite con restante 0; umbral por defecto 80; mes = día 1.

describe('FR-07 progreso: calcularProgreso', () => {
  it('AC-07.1: 400 de 500 con umbral 80 dan 80%, restante 100 y cerca_del_limite', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 400,
        umbralAviso: 80,
      }),
    ).toEqual({
      porcentajeUsado: 80,
      importeRestante: 100,
      estado: 'cerca_del_limite',
    });
  });

  it('AC-07.2: 501 de 500 dan 100.2%, restante -1 y excedido', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 501,
        umbralAviso: 80,
      }),
    ).toEqual({
      porcentajeUsado: 100.2,
      importeRestante: -1,
      estado: 'excedido',
    });
  });

  it('100% exacto: restante 0 y cerca_del_limite, no excedido', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 500,
        umbralAviso: 80,
      }),
    ).toEqual({
      porcentajeUsado: 100,
      importeRestante: 0,
      estado: 'cerca_del_limite',
    });
  });

  it('101%: excedido con restante negativo', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 505,
        umbralAviso: 80,
      }),
    ).toEqual({
      porcentajeUsado: 101,
      importeRestante: -5,
      estado: 'excedido',
    });
  });

  it('por debajo del umbral: normal', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 300,
        umbralAviso: 80,
      }),
    ).toEqual({ porcentajeUsado: 60, importeRestante: 200, estado: 'normal' });
  });

  it('sin gasto: 0%, restante igual al límite y normal', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 0,
        umbralAviso: 80,
      }),
    ).toEqual({ porcentajeUsado: 0, importeRestante: 500, estado: 'normal' });
  });

  it('umbral personalizado: 250 de 500 con umbral 50 es cerca_del_limite', () => {
    expect(
      calcularProgreso({
        importeLimite: 500,
        importeGastado: 250,
        umbralAviso: 50,
      }),
    ).toEqual({
      porcentajeUsado: 50,
      importeRestante: 250,
      estado: 'cerca_del_limite',
    });
  });

  it('redondea el porcentaje a 2 decimales (100 de 300 = 33.33%)', () => {
    expect(
      calcularProgreso({
        importeLimite: 300,
        importeGastado: 100,
        umbralAviso: 80,
      }),
    ).toEqual({
      porcentajeUsado: 33.33,
      importeRestante: 200,
      estado: 'normal',
    });
  });
});

describe('FR-07 progreso: validarMesPresupuesto', () => {
  it('acepta el primer día de un mes calendario', () => {
    expect(validarMesPresupuesto('2026-06-01')).toBe(true);
    expect(validarMesPresupuesto('2026-02-01')).toBe(true);
  });

  it('rechaza cualquier otro día y formatos inválidos', () => {
    expect(validarMesPresupuesto('2026-06-15')).toBe(false);
    expect(validarMesPresupuesto('2026-06-31')).toBe(false);
    expect(validarMesPresupuesto('junio')).toBe(false);
    expect(validarMesPresupuesto('')).toBe(false);
  });
});

describe('FR-07 progreso: umbral al copiar el mes anterior', () => {
  it('replica el umbral configurado del mes anterior', () => {
    expect(umbralParaCopia(90)).toBe(90);
    expect(umbralParaCopia(50)).toBe(50);
  });

  it('si no hubo umbral configurado, copia 80', () => {
    expect(umbralParaCopia(null)).toBe(80);
    expect(umbralParaCopia(undefined)).toBe(80);
  });
});
