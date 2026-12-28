import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTipoCambioDto } from './create-tipo-cambio.dto';

// FR-10 Multimoneda: validación de la carga de la tabla diaria de tipos de cambio.
// Falla hasta que exista src/api/multimoneda/dto/create-tipo-cambio.dto.ts (Larry).

const valido = {
  moneda_origen: 'USD',
  moneda_destino: 'ARS',
  fecha: '2026-06-10',
  valor: 1000,
};

const errores = async (cuerpo: Record<string, unknown>) =>
  validate(plainToInstance(CreateTipoCambioDto, cuerpo));

describe('FR-10 Multimoneda: CreateTipoCambioDto', () => {
  it('acepta un tipo de cambio completo', async () => {
    expect(await errores(valido)).toHaveLength(0);
  });

  it('rechaza una moneda que no es código ISO de 3 letras mayúsculas', async () => {
    expect(await errores({ ...valido, moneda_origen: 'usd' })).not.toHaveLength(
      0,
    );
    expect(await errores({ ...valido, moneda_destino: 'AR' })).not.toHaveLength(
      0,
    );
  });

  it('rechaza monedas iguales (origen y destino)', async () => {
    expect(
      await errores({ ...valido, moneda_destino: 'USD' }),
    ).not.toHaveLength(0);
  });

  it('rechaza un valor cero o negativo', async () => {
    expect(await errores({ ...valido, valor: 0 })).not.toHaveLength(0);
    expect(await errores({ ...valido, valor: -5 })).not.toHaveLength(0);
  });

  it('rechaza una fecha que no es YYYY-MM-DD', async () => {
    expect(await errores({ ...valido, fecha: '10/06/2026' })).not.toHaveLength(
      0,
    );
  });

  it('rechaza un valor con más de 8 decimales', async () => {
    expect(await errores({ ...valido, valor: 1.123456789 })).not.toHaveLength(
      0,
    );
  });
});
