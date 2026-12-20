import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { AgregarMovimientoDto } from './create.dto';
import { EditarMovimientoDto } from './update.dto';

// FR-03 (issue #34): validación del DTO con las mismas opciones que la app
// (whitelist + forbidNonWhitelisted). Escritas antes del código.

const base = {
  tipo: 'Egreso',
  estado: 1,
  fecha: new Date('2026-12-01'),
  concepto: 'compra',
  movimiento: 100,
  categoria_id: '6f9619ff-8b86-4d11-b0d4-0c2bf1a4d3e1',
  cuenta_id: '2b8a1f5e-7c3d-4e2a-9f10-5d6c7b8a9e01',
};

const validar = (clase: new () => object, extra: object = {}) =>
  validate(plainToInstance(clase, { ...base, ...extra }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const errorDe = (errores: ValidationError[], propiedad: string) =>
  errores.find((e) => e.property === propiedad);

describe('AgregarMovimientoDto (FR-03)', () => {
  // --- AC-03.7 -------------------------------------------------------------

  it('AC-03.7: acepta contraparte "Juan Pérez" y nota', async () => {
    const errores = await validar(AgregarMovimientoDto, {
      contraparte: 'Juan Pérez',
      nota: 'Pagado en efectivo',
    });
    expect(errores).toEqual([]);
  });

  it('AC-03.7: contraparte es opcional (un gasto común no la trae)', async () => {
    expect(await validar(AgregarMovimientoDto)).toEqual([]);
  });

  it('contraparte vacía o solo espacios se rechaza con mensaje claro', async () => {
    const errores = await validar(AgregarMovimientoDto, {
      contraparte: '   ',
    });
    const error = errorDe(errores, 'contraparte');
    expect(error).toBeDefined();
    expect(Object.values(error?.constraints ?? {}).join(' ')).toMatch(
      /contraparte.*(vac[ií]a|espacios)/i,
    );
  });

  it('nota acepta texto largo y no es obligatoria', async () => {
    expect(
      await validar(AgregarMovimientoDto, { nota: 'x'.repeat(500) }),
    ).toEqual([]);
  });

  // --- Importe (ya existe, se fija como regresión) --------------------------

  it('importe con más de 2 decimales se rechaza', async () => {
    const errores = await validar(AgregarMovimientoDto, {
      movimiento: 100.125,
    });
    expect(errorDe(errores, 'movimiento')).toBeDefined();
  });

  it('importe con 2 decimales es válido', async () => {
    expect(await validar(AgregarMovimientoDto, { movimiento: 100.1 })).toEqual(
      [],
    );
  });

  it('importe cero o negativo se rechaza (el signo lo da el tipo)', async () => {
    expect(
      errorDe(
        await validar(AgregarMovimientoDto, { movimiento: 0 }),
        'movimiento',
      ),
    ).toBeDefined();
    expect(
      errorDe(
        await validar(AgregarMovimientoDto, { movimiento: -5 }),
        'movimiento',
      ),
    ).toBeDefined();
  });
});

describe('EditarMovimientoDto (FR-03)', () => {
  it('AC-03.7: editar acepta contraparte y nota', async () => {
    const errores = await validar(EditarMovimientoDto, {
      contraparte: 'Ana Gómez',
      nota: 'Reembolso',
    });
    expect(errores).toEqual([]);
  });

  it('editar con contraparte vacía se rechaza', async () => {
    const errores = await validar(EditarMovimientoDto, { contraparte: '' });
    expect(errorDe(errores, 'contraparte')).toBeDefined();
  });
});
