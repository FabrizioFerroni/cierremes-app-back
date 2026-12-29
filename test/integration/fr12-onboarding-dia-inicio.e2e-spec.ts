import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { cliente, crearApp } from '../support/app';

// FR-12 onboarding (issue #31) + FR-11 AC-11.5: día de inicio de mes en la primera configuración.
// CONTRATO (Tim, pendiente de confirmar por Jensen; implementa Larry):
//   POST /perfil/configuracion-inicial acepta dia_inicio_mes (entero 1..28, opcional).
//   Se guarda en usuarios.dia_inicio_mes y GET /perfil lo devuelve como diaInicioMes.
//   Sin valor: día 1. Fuera de rango: 400 y no se crea cuenta ni se marca configurado.

const CLAVE = 'Clave-Dia-Inicio-1';

describe('FR-12 onboarding: día de inicio de mes (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  const usuarioSinConfigurar = async () => {
    const email = `${randomUUID()}@test.local`;
    const usuario = await db.getRepository('UsuarioEntity').save({
      nombre: 'Dia',
      apellido: 'Inicio',
      email,
      password: await hashPassword(CLAVE),
      token: `token-secreto-${randomUUID()}`,
      active: true,
    });
    return cliente(app, usuario.id, email);
  };

  const cuerpo = (extra: Record<string, unknown> = {}) => ({
    cuenta: { nombre: 'Billetera', saldo: 0, moneda: 'ARS', tipo: 'Efectivo' },
    moneda_base: 'ARS',
    ...extra,
  });

  it('guarda el día de inicio elegido y GET /perfil lo devuelve', async () => {
    const u = await usuarioSinConfigurar();

    await u
      .post('/perfil/configuracion-inicial', cuerpo({ dia_inicio_mes: 15 }))
      .expect(201);

    const perfil = await u.get('/perfil').expect(200);
    expect(perfil.body.data.diaInicioMes).toBe(15);
  });

  it.each([1, 28])('acepta el límite válido %i', async (dia) => {
    const u = await usuarioSinConfigurar();

    await u
      .post('/perfil/configuracion-inicial', cuerpo({ dia_inicio_mes: dia }))
      .expect(201);

    const perfil = await u.get('/perfil').expect(200);
    expect(perfil.body.data.diaInicioMes).toBe(dia);
  });

  it('sin dia_inicio_mes queda el día 1', async () => {
    const u = await usuarioSinConfigurar();

    await u.post('/perfil/configuracion-inicial', cuerpo()).expect(201);

    const perfil = await u.get('/perfil').expect(200);
    expect(perfil.body.data.diaInicioMes).toBe(1);
  });

  it.each([0, 29])(
    'el día %i responde 400, no crea cuenta y sigue pendiente',
    async (dia) => {
      const u = await usuarioSinConfigurar();

      const res = await u
        .post('/perfil/configuracion-inicial', cuerpo({ dia_inicio_mes: dia }))
        .expect(400);
      expect(JSON.stringify(res.body)).toContain('entre 1 y 28');

      const estado = await u.get('/perfil/configuracion-inicial').expect(200);
      expect(estado.body.data.pendiente).toBe(true);
      const perfil = await u.get('/perfil').expect(200);
      expect(perfil.body.data.diaInicioMes).toBe(1);
    },
  );
});
