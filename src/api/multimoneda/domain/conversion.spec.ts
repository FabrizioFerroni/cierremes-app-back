import {
  diferenciaCambio,
  proponerMonedaBase,
  resolverConversion,
} from './conversion';

// FR-10 Multimoneda: reglas puras de conversión a moneda base (sin base de datos).
// Falla hasta que exista src/api/multimoneda/domain/conversion.ts (Larry).

describe('FR-10 Multimoneda: resolverConversion', () => {
  it('movimiento en la moneda base no se convierte (TC 1, no_requiere)', () => {
    expect(
      resolverConversion({
        importe: 250,
        moneda: 'ARS',
        monedaBase: 'ARS',
        tipoCambioGuardado: null,
        tcTabla: null,
      }),
    ).toEqual({ tcAplicado: 1, estado: 'no_requiere', importeBase: 250 });
  });

  it('AC-10.1: 100 USD con TC 1,1 guardado contra ARS valen 110 ARS', () => {
    expect(
      resolverConversion({
        importe: 100,
        moneda: 'USD',
        monedaBase: 'ARS',
        tipoCambioGuardado: { valor: 1.1, monedaBaseTc: 'ARS' },
        tcTabla: null,
      }),
    ).toEqual({ tcAplicado: 1.1, estado: 'convertido', importeBase: 110 });
  });

  it('redondea el importe base a 2 decimales', () => {
    expect(
      resolverConversion({
        importe: 33.333,
        moneda: 'USD',
        monedaBase: 'ARS',
        tipoCambioGuardado: { valor: 1.1, monedaBaseTc: 'ARS' },
        tcTabla: null,
      }).importeBase,
    ).toBe(36.67);
  });

  it('AC-10.6: sin TC guardado ni de tabla queda pendiente y no inventa un 1:1', () => {
    expect(
      resolverConversion({
        importe: 50,
        moneda: 'USD',
        monedaBase: 'ARS',
        tipoCambioGuardado: null,
        tcTabla: null,
      }),
    ).toEqual({ tcAplicado: null, estado: 'pendiente', importeBase: null });
  });

  it('usa el TC de tabla cuando el movimiento no tiene TC guardado', () => {
    expect(
      resolverConversion({
        importe: 10,
        moneda: 'USD',
        monedaBase: 'ARS',
        tipoCambioGuardado: null,
        tcTabla: { valor: 1000 },
      }),
    ).toEqual({ tcAplicado: 1000, estado: 'convertido', importeBase: 10000 });
  });

  it('el TC guardado gana sobre la tabla si fue cotizado contra la base actual', () => {
    expect(
      resolverConversion({
        importe: 100,
        moneda: 'USD',
        monedaBase: 'ARS',
        tipoCambioGuardado: { valor: 1.1, monedaBaseTc: 'ARS' },
        tcTabla: { valor: 1.2 },
      }).tcAplicado,
    ).toBe(1.1);
  });

  it('AC-10.7: un TC guardado contra ARS no se aplica si la base ahora es EUR', () => {
    expect(
      resolverConversion({
        importe: 100,
        moneda: 'USD',
        monedaBase: 'EUR',
        tipoCambioGuardado: { valor: 1.5, monedaBaseTc: 'ARS' },
        tcTabla: null,
      }),
    ).toEqual({ tcAplicado: null, estado: 'pendiente', importeBase: null });
  });

  it('AC-10.7: con tabla USD→EUR, la base EUR consolida y el importe original no cambia', () => {
    const resultado = resolverConversion({
      importe: 100,
      moneda: 'USD',
      monedaBase: 'EUR',
      tipoCambioGuardado: { valor: 1.5, monedaBaseTc: 'ARS' },
      tcTabla: { valor: 0.9 },
    });
    expect(resultado).toEqual({
      tcAplicado: 0.9,
      estado: 'convertido',
      importeBase: 90,
    });
  });
});

describe('FR-10 Multimoneda: diferenciaCambio (AC-10.3)', () => {
  it('EUR 100 a 1100 ARS contra USD 108 a 1000 ARS: diferencia 2000 ARS', () => {
    expect(
      diferenciaCambio({ importeBase: 110000 }, { importeBase: 108000 }),
    ).toBe(2000);
  });

  it('diferencia negativa cuando el destino vale más que el origen', () => {
    expect(diferenciaCambio({ importeBase: 100 }, { importeBase: 120 })).toBe(
      -20,
    );
  });

  it('queda null si falta alguno de los dos valores base (pendiente)', () => {
    expect(
      diferenciaCambio({ importeBase: 100 }, { importeBase: null }),
    ).toBeNull();
    expect(
      diferenciaCambio({ importeBase: null }, { importeBase: 100 }),
    ).toBeNull();
  });
});

describe('FR-10 Multimoneda: proponerMonedaBase (AC-10.5)', () => {
  it('sin país detectable propone ARS con origen defecto', () => {
    expect(proponerMonedaBase(null)).toEqual({
      monedaBase: 'ARS',
      origen: 'defecto',
    });
  });

  it('con país conocido propone su moneda con origen pais', () => {
    expect(proponerMonedaBase('UY')).toEqual({
      monedaBase: 'UYU',
      origen: 'pais',
    });
  });

  it('normaliza el código de país a mayúsculas', () => {
    expect(proponerMonedaBase('ar')).toEqual({
      monedaBase: 'ARS',
      origen: 'pais',
    });
  });

  it('país desconocido cae en ARS con origen defecto', () => {
    expect(proponerMonedaBase('XX')).toEqual({
      monedaBase: 'ARS',
      origen: 'defecto',
    });
  });
});
