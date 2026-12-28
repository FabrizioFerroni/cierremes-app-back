import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { hashPassword } from '@/shared/utils/functions/validate-passwords';
import { cliente, crearApp } from '../support/app';

// FR-12 Onboarding de primera configuración (issue #31, comentario del owner 8135785048).
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// Rutas nuevas (fallan hasta implementarlas):
//   GET  /perfil/configuracion-inicial -> 200 { data: { pendiente: boolean } }
//   POST /perfil/configuracion-inicial { cuenta: { nombre, saldo, moneda, tipo },
//        moneda_base, zona_horaria?, formato_fecha? } -> 201 { data: mensaje }
//        400 si falta la cuenta o la moneda base es inválida; 409 si ya estaba completa.
// Guardado: crea la primera cuenta con su moneda y guarda moneda_base y preferencias
// en usuarios. Usuario nuevo = verificado (active) y sin cuentas ni configuración.

const CLAVE = 'Clave-Onboarding-1';

describe('FR-12 Onboarding de primera configuración (integración)', () => {
  let app: INestApplication;
  let db: DataSource;

  beforeAll(async () => ({ app, db } = await crearApp()));
  afterAll(() => app.close());

  // Usuario verificado, sin cuentas: no usa crearPersona porque ese crea una cuenta.
  const usuarioSinConfigurar = async () => {
    const email = `${randomUUID()}@test.local`;
    const usuario = await db.getRepository('UsuarioEntity').save({
      nombre: 'Nuevo',
      apellido: 'Test',
      email,
      password: await hashPassword(CLAVE),
      token: `token-secreto-${randomUUID()}`,
      active: true,
    });
    return cliente(app, usuario.id, email);
  };

  const cuerpoValido = {
    cuenta: {
      nombre: 'Billetera USD',
      saldo: 0,
      moneda: 'USD',
      tipo: 'Efectivo',
    },
    moneda_base: 'USD',
    zona_horaria: 'America/Argentina/Cordoba',
    formato_fecha: 'YYYY-MM-DD',
  };

  const estado = (u: Awaited<ReturnType<typeof usuarioSinConfigurar>>) =>
    u.get('/perfil/configuracion-inicial');

  describe('estado pendiente antes de configurar', () => {
    it('un usuario verificado sin configuración figura como pendiente', async () => {
      const u = await usuarioSinConfigurar();

      const res = await estado(u).expect(200);

      expect(res.body.data.pendiente).toBe(true);
    });

    it('sin token responde 401', async () => {
      await request(app.getHttpServer())
        .get('/perfil/configuracion-inicial')
        .expect(401);
      await request(app.getHttpServer())
        .post('/perfil/configuracion-inicial')
        .send(cuerpoValido)
        .expect(401);
    });
  });

  describe('guardado correcto', () => {
    it('crea la primera cuenta con su moneda y guarda la moneda base y preferencias', async () => {
      const u = await usuarioSinConfigurar();

      await u.post('/perfil/configuracion-inicial', cuerpoValido).expect(201);

      const cuentas = await db
        .getRepository('CuentaEntity')
        .find({ where: { usuario: { id: u.id } } });
      expect(cuentas).toHaveLength(1);
      expect(cuentas[0].nombre).toBe('Billetera USD');
      expect(cuentas[0].moneda).toBe('USD');

      const usuario = await db.query(
        `SELECT moneda_base, zona_horaria, formato_fecha
           FROM usuarios
          WHERE id = $1`,
        [u.id],
      );
      expect(usuario[0].moneda_base).toBe('USD');
      expect(usuario[0].zona_horaria).toBe('America/Argentina/Cordoba');
      expect(usuario[0].formato_fecha).toBe('YYYY-MM-DD');
    });

    it('después de guardar, el estado ya no está pendiente', async () => {
      const u = await usuarioSinConfigurar();
      await u.post('/perfil/configuracion-inicial', cuerpoValido).expect(201);

      const res = await estado(u).expect(200);

      expect(res.body.data.pendiente).toBe(false);
    });

    it('moneda base inválida responde 400 y no crea cuenta', async () => {
      const u = await usuarioSinConfigurar();

      await u
        .post('/perfil/configuracion-inicial', {
          ...cuerpoValido,
          moneda_base: 'XXXX',
        })
        .expect(400);

      const cuentas = await db
        .getRepository('CuentaEntity')
        .find({ where: { usuario: { id: u.id } } });
      expect(cuentas).toHaveLength(0);
      expect((await estado(u).expect(200)).body.data.pendiente).toBe(true);
    });

    it('sin cuenta en el cuerpo responde 400', async () => {
      const u = await usuarioSinConfigurar();

      await u
        .post('/perfil/configuracion-inicial', {
          moneda_base: 'ARS',
        })
        .expect(400);
    });
  });

  describe('no se puede repetir una vez hecha', () => {
    it('la segunda configuración responde 409 y no crea otra cuenta', async () => {
      const u = await usuarioSinConfigurar();
      await u.post('/perfil/configuracion-inicial', cuerpoValido).expect(201);

      await u
        .post('/perfil/configuracion-inicial', {
          ...cuerpoValido,
          cuenta: { ...cuerpoValido.cuenta, nombre: 'Otra cuenta' },
          moneda_base: 'EUR',
        })
        .expect(409);

      const cuentas = await db
        .getRepository('CuentaEntity')
        .find({ where: { usuario: { id: u.id } } });
      expect(cuentas).toHaveLength(1);
      expect(cuentas[0].nombre).toBe('Billetera USD');

      const usuario = await db.query(
        'SELECT moneda_base FROM usuarios WHERE id = $1',
        [u.id],
      );
      expect(usuario[0].moneda_base).toBe('USD');
    });
  });
});
