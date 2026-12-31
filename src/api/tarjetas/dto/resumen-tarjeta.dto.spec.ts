import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CrearResumenTarjetaDto } from './resumen-tarjeta.dto';

// FR-15.3 (issue #73, sub-issue de #41): POST /tarjetas/:tarjetaId/resumenes.
// TDD: test unitario escrito antes de la implementación. Debe fallar hasta
// que exista CrearResumenTarjetaDto con periodo AAAA-MM.
describe('CrearResumenTarjetaDto (unit)', () => {
  const validar = async (body: Record<string, unknown>) =>
    validate(plainToInstance(CrearResumenTarjetaDto, body));

  it('acepta un período AAAA-MM válido', async () => {
    const errores = await validar({ periodo: '2027-01' });
    expect(errores).toHaveLength(0);
  });

  it('rechaza un mes fuera de 01..12', async () => {
    const errores = await validar({ periodo: '2027-13' });
    expect(errores.map((e) => e.property)).toContain('periodo');
  });

  it('rechaza un período con otro separador o con día', async () => {
    expect(
      (await validar({ periodo: '2027/01' })).map((e) => e.property),
    ).toContain('periodo');
    expect(
      (await validar({ periodo: '2027-01-01' })).map((e) => e.property),
    ).toContain('periodo');
  });

  it('rechaza el body sin período', async () => {
    const errores = await validar({});
    expect(errores.map((e) => e.property)).toContain('periodo');
  });
});
