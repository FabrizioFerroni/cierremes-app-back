import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EliminarCuentaDto } from './eliminar-cuenta.dto';

// FR-11 Perfil: confirmación de eliminación de cuenta (AC-11.3).
// Falla hasta que exista src/api/perfil/dto/eliminar-cuenta.dto.ts (Larry).
// Debe escribirse "ELIMINAR" exacto: sin minúsculas, sin espacios, sin otra palabra.

const errores = async (cuerpo: Record<string, unknown>) =>
  validate(plainToInstance(EliminarCuentaDto, cuerpo));

describe('FR-11 Perfil: EliminarCuentaDto', () => {
  it('acepta la confirmación exacta "ELIMINAR"', async () => {
    expect(await errores({ confirmacion: 'ELIMINAR' })).toHaveLength(0);
  });

  it.each([
    'eliminar',
    'Eliminar',
    'ELIMINAR ',
    ' ELIMINAR',
    'BORRAR',
    'SI',
    '',
  ])('rechaza la confirmación %p', async (texto) => {
    expect(await errores({ confirmacion: texto })).not.toHaveLength(0);
  });

  it('rechaza el cuerpo sin confirmación', async () => {
    expect(await errores({})).not.toHaveLength(0);
  });

  it('rechaza campos extra en el cuerpo', async () => {
    expect(
      await errores({ confirmacion: 'ELIMINAR', motivo: 'no lo uso' }),
    ).not.toHaveLength(0);
  });
});
