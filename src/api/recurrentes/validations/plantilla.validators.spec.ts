import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CrearRecurrenteDto } from '../dto/create-recurrente.dto';

// Borde de entrada: valores crudos del request que el dominio ya no contempla.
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

const validar = (extra: Record<string, unknown>) =>
  validate(plainToInstance(CrearRecurrenteDto, { ...base, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const propiedades = (errores: ValidationError[]) =>
  errores.map((e) => e.property);

describe('validadores de plantilla (borde de entrada)', () => {
  it('una frecuencia desconocida se rechaza sobre frecuencia y dia_ejecucion', async () => {
    const props = propiedades(await validar({ frecuencia: 'diaria' }));
    expect(props).toContain('frecuencia');
    expect(props).toContain('dia_ejecucion');
  });

  it('una frecuencia no textual se rechaza', async () => {
    expect(propiedades(await validar({ frecuencia: 7 }))).toContain(
      'frecuencia',
    );
  });

  it('un dia_ejecucion no numérico se rechaza', async () => {
    expect(propiedades(await validar({ dia_ejecucion: '5' }))).toContain(
      'dia_ejecucion',
    );
  });

  it('una fecha_fin no textual (número) se rechaza sobre fecha_fin', async () => {
    expect(propiedades(await validar({ fecha_fin: 20271231 }))).toContain(
      'fecha_fin',
    );
  });

  it('una fecha_fin que no es fecha real se rechaza sobre fecha_fin', async () => {
    expect(propiedades(await validar({ fecha_fin: '2027-02-30' }))).toContain(
      'fecha_fin',
    );
  });

  it('una fecha_inicio inválida se rechaza solo sobre fecha_inicio, sin doble error en fecha_fin', async () => {
    for (const fecha_inicio of ['2027-13-01', 20270101]) {
      const props = propiedades(
        await validar({ fecha_inicio, fecha_fin: '2027-12-31' }),
      );
      expect(props).toContain('fecha_inicio');
      expect(props).not.toContain('fecha_fin');
    }
  });
});
