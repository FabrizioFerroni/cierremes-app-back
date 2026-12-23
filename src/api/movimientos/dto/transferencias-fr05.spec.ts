import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { AgregarMovimientoDto } from './create.dto';

// FR-05 (issue #54): validación del DTO de movimientos para transferencias
// externas (egreso con contraparte) y alias/CBU en campo aparte.
// Pruebas escritas antes del código. Supuesto de contrato: el campo se llama
// `alias_cbu` (a confirmar).

const externa = {
  tipo: 'Egreso',
  estado: 1,
  fecha: new Date('2026-03-10'),
  concepto: 'envío a María',
  movimiento: 200,
  categoria_id: '6f9619ff-8b86-4d11-b0d4-0c2bf1a4d3e1',
  cuenta_id: '2b8a1f5e-7c3d-4e2a-9f10-5d6c7b8a9e01',
  transferencia_tipo: 'externa',
  contraparte: 'María Gómez',
};

const validar = (extra: object = {}) =>
  validate(plainToInstance(AgregarMovimientoDto, { ...externa, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const errorDe = (errores: ValidationError[], propiedad: string) =>
  errores.find((e) => e.property === propiedad);

describe('Transferencia externa en AgregarMovimientoDto (FR-05)', () => {
  // --- AC-05.5 -------------------------------------------------------------
  it('AC-05.5: una externa de egreso con contraparte es válida', async () => {
    expect(await validar()).toEqual([]);
  });

  it('AC-05.5: una externa que no es egreso se rechaza', async () => {
    const errores = await validar({ tipo: 'Ingreso' });
    expect(errores.length).toBeGreaterThan(0);
  });

  // --- AC-05.6 -------------------------------------------------------------
  it('AC-05.6: una externa sin contraparte se rechaza con error sobre contraparte', async () => {
    const errores = await validar({ contraparte: undefined });
    expect(errorDe(errores, 'contraparte')).toBeDefined();
  });

  it('AC-05.6: una externa con contraparte solo con espacios se rechaza', async () => {
    const errores = await validar({ contraparte: '   ' });
    expect(errorDe(errores, 'contraparte')).toBeDefined();
  });

  // --- AC-05.9 -------------------------------------------------------------
  it('AC-05.9: acepta alias/CBU opcional en un campo aparte de la contraparte', async () => {
    expect(await validar({ alias_cbu: 'maria.gomez.alias' })).toEqual([]);
  });

  it('AC-05.9: una externa sin alias/CBU también es válida', async () => {
    expect(await validar({ alias_cbu: undefined })).toEqual([]);
  });

  it('AC-05.9: el alias/CBU no reemplaza a la contraparte obligatoria', async () => {
    const errores = await validar({
      contraparte: undefined,
      alias_cbu: 'maria.gomez.alias',
    });
    expect(errorDe(errores, 'contraparte')).toBeDefined();
  });
});
