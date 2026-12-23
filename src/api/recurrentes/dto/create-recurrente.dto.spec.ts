import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CrearRecurrenteDto } from './create-recurrente.dto';

// FR-06 (issue #40), nivel unitario: validación del DTO de plantillas.
// Pruebas escritas antes del código: deben fallar hasta que exista
// CrearRecurrenteDto en ./create-recurrente.dto.ts.
// Supuestos de contrato (campos snake_case como el resto de la API):
//   importe > 0; fecha_inicio y fecha_fin 'YYYY-MM-DD'; fecha_fin >= fecha_inicio;
//   mensual: dia_ejecucion 1..31; semanal: 1..7 (ISO); anual: dia_ejecucion
//   igual al día de fecha_inicio (decisión propuesta: si no coincide, se rechaza).

const base = {
  concepto: 'Alquiler',
  tipo: 'Egreso',
  importe: 1500.5,
  categoria_id: '6f9619ff-8b86-4d11-b0d4-0c2bf1a4d3e1',
  cuenta_id: '2b8a1f5e-7c3d-4e2a-9f10-5d6c7b8a9e01',
  frecuencia: 'mensual',
  dia_ejecucion: 5,
  fecha_inicio: '2027-01-01',
  fecha_fin: null,
  estado: 'activa',
};

const validar = (extra: object = {}) =>
  validate(plainToInstance(CrearRecurrenteDto, { ...base, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const errorDe = (errores: ValidationError[], propiedad: string) =>
  errores.find((e) => e.property === propiedad);

describe('FR-06 validación de CrearRecurrenteDto (unitario)', () => {
  it('acepta una plantilla mensual válida', async () => {
    expect(await validar()).toHaveLength(0);
  });

  it('AC-06.6: rechaza importe 0 y negativo, con error sobre importe', async () => {
    expect(errorDe(await validar({ importe: 0 }), 'importe')).toBeDefined();
    expect(errorDe(await validar({ importe: -5 }), 'importe')).toBeDefined();
  });

  it('AC-06.6: rechaza fecha_fin anterior a fecha_inicio, con error sobre fecha_fin', async () => {
    expect(
      errorDe(await validar({ fecha_fin: '2026-12-31' }), 'fecha_fin'),
    ).toBeDefined();
  });

  it('AC-06.6: rechaza una fecha_inicio que no es una fecha real', async () => {
    expect(
      errorDe(await validar({ fecha_inicio: '2027-13-01' }), 'fecha_inicio'),
    ).toBeDefined();
  });

  it('AC-06.6: rechaza una frecuencia fuera de mensual, semanal y anual', async () => {
    expect(
      errorDe(await validar({ frecuencia: 'diaria' }), 'frecuencia'),
    ).toBeDefined();
  });

  it('AC-06.8: mensual acepta día 31 y rechaza día 32', async () => {
    expect(
      errorDe(await validar({ dia_ejecucion: 31 }), 'dia_ejecucion'),
    ).toBeUndefined();
    expect(
      errorDe(await validar({ dia_ejecucion: 32 }), 'dia_ejecucion'),
    ).toBeDefined();
  });

  it('AC-06.8: semanal acepta 1..7 (ISO) y rechaza 8', async () => {
    expect(
      errorDe(
        await validar({ frecuencia: 'semanal', dia_ejecucion: 7 }),
        'dia_ejecucion',
      ),
    ).toBeUndefined();
    expect(
      errorDe(
        await validar({ frecuencia: 'semanal', dia_ejecucion: 8 }),
        'dia_ejecucion',
      ),
    ).toBeDefined();
  });

  it('AC-06.8: anual con día distinto al de fecha_inicio se rechaza', async () => {
    expect(
      errorDe(
        await validar({
          frecuencia: 'anual',
          dia_ejecucion: 15,
          fecha_inicio: '2027-03-20',
        }),
        'dia_ejecucion',
      ),
    ).toBeDefined();
  });

  it('AC-06.7: cuenta_id y categoria_id deben ser UUID', async () => {
    expect(
      errorDe(await validar({ cuenta_id: 'no-uuid' }), 'cuenta_id'),
    ).toBeDefined();
    expect(
      errorDe(await validar({ categoria_id: 'no-uuid' }), 'categoria_id'),
    ).toBeDefined();
  });
});
