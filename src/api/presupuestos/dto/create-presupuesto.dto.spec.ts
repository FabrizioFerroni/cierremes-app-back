import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CrearPresupuestoDto } from './create-presupuesto.dto';

// FR-07 Presupuestos (issue #42), nivel unitario: validación del DTO de alta.
// Escritas antes del código: fallan hasta que exista ./create-presupuesto.dto.ts.
// Supuestos de contrato (snake_case en el cuerpo):
//   categoria_id uuid o null (null = global del mes); mes 'YYYY-MM-DD' día 1;
//   importe_limite > 0; umbral_aviso opcional 1..100; tipo no se envía (fijo Egreso).

const base = {
  categoria_id: '6f9619ff-8b86-4d11-b0d4-0c2bf1a4d3e1',
  mes: '2026-06-01',
  importe_limite: 500,
};

const errores = async (cuerpo: Record<string, unknown>) => {
  const dto = plainToInstance(CrearPresupuestoDto, cuerpo);
  const lista: ValidationError[] = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return lista.map((e) => e.property);
};

describe('FR-07 presupuestos: CrearPresupuestoDto', () => {
  it('acepta un presupuesto de categoría válido', async () => {
    expect(await errores(base)).toEqual([]);
  });

  it('acepta el global del mes con categoria_id null', async () => {
    expect(await errores({ ...base, categoria_id: null })).toEqual([]);
  });

  it('acepta umbral_aviso dentro de 1..100 y sin umbral (80 por defecto)', async () => {
    expect(await errores({ ...base, umbral_aviso: 90 })).toEqual([]);
    expect(await errores({ ...base, umbral_aviso: 1 })).toEqual([]);
    expect(await errores({ ...base, umbral_aviso: 100 })).toEqual([]);
  });

  it('rechaza importe_limite 0 o negativo', async () => {
    expect(await errores({ ...base, importe_limite: 0 })).toContain(
      'importe_limite',
    );
    expect(await errores({ ...base, importe_limite: -5 })).toContain(
      'importe_limite',
    );
  });

  it('rechaza umbral_aviso 0 y 101', async () => {
    expect(await errores({ ...base, umbral_aviso: 0 })).toContain(
      'umbral_aviso',
    );
    expect(await errores({ ...base, umbral_aviso: 101 })).toContain(
      'umbral_aviso',
    );
  });

  it('rechaza un mes que no es día 1', async () => {
    expect(await errores({ ...base, mes: '2026-06-15' })).toContain('mes');
  });

  it('rechaza categoria_id que no es uuid', async () => {
    expect(await errores({ ...base, categoria_id: 'no-uuid' })).toContain(
      'categoria_id',
    );
  });

  it('no acepta tipo ni campos ajenos (tipo siempre Egreso)', async () => {
    expect(await errores({ ...base, tipo: 'Ingreso' })).toContain('tipo');
  });
});
