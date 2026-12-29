import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PerfilErrorMensaje } from '../messages/perfil.message';
import { ConfiguracionInicialDto } from './configuracion-inicial.dto';

// FR-12 onboarding (issue #31) + FR-11 AC-11.5: la primera configuración acepta el día de inicio de mes.
// Falla hasta que ConfiguracionInicialDto tenga el campo dia_inicio_mes (Larry).

const base = {
  cuenta: { nombre: 'Billetera', saldo: 0, moneda: 'ARS', tipo: 'Efectivo' },
  moneda_base: 'ARS',
};

const errores = async (extra: Record<string, unknown>) =>
  validate(plainToInstance(ConfiguracionInicialDto, { ...base, ...extra }));

describe('FR-12 onboarding: ConfiguracionInicialDto.dia_inicio_mes', () => {
  it('sin dia_inicio_mes el cuerpo sigue siendo válido', async () => {
    expect(await errores({})).toHaveLength(0);
  });

  it.each([1, 5, 15, 28])('acepta el día de inicio %i', async (dia) => {
    expect(await errores({ dia_inicio_mes: dia })).toHaveLength(0);
  });

  it.each([0, -3, 29, 31, 2.5])('rechaza el día de inicio %p', async (dia) => {
    const e = await errores({ dia_inicio_mes: dia });
    expect(e).not.toHaveLength(0);
    const mensajes = e.flatMap((err) => Object.values(err.constraints ?? {}));
    expect(mensajes).toContain(PerfilErrorMensaje.DIA_INICIO);
  });

  it('rechaza un día que llega como texto con el mensaje de rango', async () => {
    const e = await errores({ dia_inicio_mes: '5' });
    const mensajes = e.flatMap((err) => Object.values(err.constraints ?? {}));
    expect(mensajes).toContain(PerfilErrorMensaje.DIA_INICIO);
  });
});
