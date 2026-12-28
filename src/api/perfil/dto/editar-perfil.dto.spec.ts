import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { EditarPerfilDto } from './editar-perfil.dto';

// FR-11 Perfil y preferencias: validación de la edición de perfil (AC-11.1, AC-11.2, AC-11.5).
// Falla hasta que exista src/api/perfil/dto/editar-perfil.dto.ts (Larry).
// Las reglas que dependen de la base (zona IANA, CM022) se prueban en integración.

const errores = async (cuerpo: Record<string, unknown>) =>
  validate(plainToInstance(EditarPerfilDto, cuerpo));

describe('FR-11 Perfil: EditarPerfilDto', () => {
  it('acepta un cuerpo vacío (ninguna preferencia es obligatoria)', async () => {
    expect(await errores({})).toHaveLength(0);
  });

  it('acepta cada preferencia válida', async () => {
    const cuerpo = {
      nombre: 'Ana',
      apellido: 'Pérez',
      pais: 'ES',
      moneda_base: 'EUR',
      zona_horaria: 'Europe/Madrid',
      formato_fecha: 'YYYY-MM-DD',
      dia_inicio_mes: 5,
    };
    expect(await errores(cuerpo)).toHaveLength(0);
  });

  it.each([1, 15, 28])('acepta el día de inicio de mes %i', async (dia) => {
    expect(await errores({ dia_inicio_mes: dia })).toHaveLength(0);
  });

  it.each([0, 29, 31, -1])(
    'rechaza el día de inicio de mes %i (solo 1..28)',
    async (dia) => {
      expect(await errores({ dia_inicio_mes: dia })).not.toHaveLength(0);
    },
  );

  it('rechaza un día de inicio que no es número entero', async () => {
    expect(await errores({ dia_inicio_mes: '5' })).not.toHaveLength(0);
    expect(await errores({ dia_inicio_mes: 5.5 })).not.toHaveLength(0);
  });

  it.each(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'])(
    'acepta el formato de fecha %s',
    async (formato) => {
      expect(await errores({ formato_fecha: formato })).toHaveLength(0);
    },
  );

  it.each(['DD-MM-YYYY', 'dd/mm/yyyy', 'AAAA-MM-DD'])(
    'rechaza el formato de fecha %s',
    async (formato) => {
      expect(await errores({ formato_fecha: formato })).not.toHaveLength(0);
    },
  );

  it.each(['usd', 'US', 'DOLAR', '', 123])(
    'rechaza la moneda base inválida %p (ISO 4217, tres letras mayúsculas)',
    async (moneda) => {
      expect(await errores({ moneda_base: moneda })).not.toHaveLength(0);
    },
  );

  it('rechaza una zona horaria vacía', async () => {
    expect(await errores({ zona_horaria: '' })).not.toHaveLength(0);
  });

  it('rechaza el país con formato inválido (dos letras mayúsculas)', async () => {
    expect(await errores({ pais: 'argentina' })).not.toHaveLength(0);
  });

  it('rechaza campos que no existen en el perfil (usuario_id, email, password)', async () => {
    for (const campo of ['usuario_id', 'email', 'password']) {
      expect(await errores({ [campo]: 'x' })).not.toHaveLength(0);
    }
  });
});
