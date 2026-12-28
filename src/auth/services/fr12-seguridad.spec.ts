import { BadRequestException, HttpException } from '@nestjs/common';
import {
  ClassConstructor,
  instanceToPlain,
  plainToInstance,
} from 'class-transformer';
import { AuthService } from './auth.service';
import { AuthMessagesError } from '../errors/error-messages';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { ResponseCuentaDto } from '@/api/cuentas/dto/response/response.cuenta.dto';
import { ResponseMovimientoDto } from '@/api/movimientos/dto/response/response.movimiento.dto';
import { validatePassword } from '@/shared/utils/functions/validate-passwords';

// FR-12 Seguridad y privacidad: pruebas unitarias. AC-12.2, AC-12.3 y AC-12.4.
// CONTRATO PROPUESTO por Tim (pendiente de confirmar por Jensen; implementa Larry).
// - AC-12.3: el bloqueo por intentos fallidos es TEMPORAL: responde 423 Locked con un
//   mensaje que menciona "temporal" y el header Retry-After. El usuario NO se desactiva
//   (active sigue en true). Hoy el código pone active=false (bloqueo permanente) y
//   responde 400: estas pruebas deben fallar hasta el cambio.
// - AC-12.4: un token de recuperación usado no se reutiliza (400, mismo mensaje que hoy).
// - AC-12.2: las respuestas de cuentas y movimientos no exponen password, token ni email.

jest.mock('@/shared/utils/functions/validate-passwords', () => ({
  validatePassword: jest.fn(),
  hashPassword: jest.fn(async (texto: string) => `hash:${texto}`),
}));

const validarClave = validatePassword as jest.MockedFunction<
  typeof validatePassword
>;

const EMAIL = 'ana.fr12@test.local';
const CLAVE_CORRECTA = 'Clave-Correcta-1';
const CLAVE_MALA = 'Clave-Mala-2';
const ID_USUARIO = '3f1c6a52-6c1e-4d7e-9a2b-1d2e3f4a5b6c';

const usuarioActivo = {
  id: ID_USUARIO,
  nombre: 'Ana',
  apellido: 'Test',
  email: EMAIL,
  password: 'hash:guardado',
  active: true,
};

function crearServicio() {
  // Repositorio en memoria: guarda el estado del usuario entre llamadas y devuelve
  // una copia en cada lectura, como lo haría la base. Así el servicio no muta un
  // objeto compartido entre pruebas ni entre intentos.
  const estado: {
    intentosFallidos: number;
    bloqueadoHasta: Date | null;
  } & typeof usuarioActivo = {
    ...usuarioActivo,
    intentosFallidos: 0,
    bloqueadoHasta: null,
  };
  const authRepository = {
    obtenerPorEmail: jest.fn(async () => ({ ...estado })),
  };
  const userRepository = {
    // Escritura por lectura-modificación-escritura (la usa el servicio hoy).
    actualizar: jest.fn(async (_id: string, cambios: object) => {
      Object.assign(estado, cambios);
      return { ...estado };
    }),
    // Incremento atómico: suma en el almacén y devuelve el nuevo valor.
    // Lo usa la versión de Larry que evita perder conteos en paralelo.
    incrementarIntentos: jest.fn(async (_id: string) => {
      estado.intentosFallidos = (estado.intentosFallidos ?? 0) + 1;
      return estado.intentosFallidos;
    }),
    update: jest.fn(async () => ({ ...estado })),
    guardar: jest.fn(),
    usuarioYaExiste: jest.fn(),
  };
  const tokenService = {
    verifyTokenCatch: jest.fn().mockReturnValue({ email: EMAIL, id: 'tok-1' }),
    findByTokenId: jest.fn().mockResolvedValue({ id: 7, isUsed: true }),
    updateToken: jest.fn(),
  };
  const servicio = new AuthService(
    authRepository as never,
    userRepository as never,
    { transformDtoObject: jest.fn() } as never,
    tokenService as never,
    { emit: jest.fn() } as never,
    { sendMail: jest.fn() } as never,
    {} as never,
  );
  return { servicio, authRepository, userRepository, tokenService };
}

describe('FR-12 unitario: AC-12.3 bloqueo temporal del login', () => {
  beforeEach(() => {
    process.env.MAX_PASS_FAILURES = '5';
    validarClave.mockReset();
    validarClave.mockResolvedValue(false);
  });

  const intentar = (servicio: AuthService, password: string) =>
    servicio.login({ email: EMAIL, password } as never);

  it('AC-12.3: los 4 primeros fallos responden 400 de credenciales inválidas', async () => {
    const { servicio } = crearServicio();

    for (let i = 0; i < 4; i++) {
      const error = await intentar(servicio, CLAVE_MALA).catch((e) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.getStatus()).toBe(400);
      expect(error.message).toBe(AuthMessagesError.PASSWORD_OR_EMAIL_INVALID);
    }
  });

  it('AC-12.3: el quinto fallo bloquea con 423 y mensaje temporal', async () => {
    const { servicio } = crearServicio();
    for (let i = 0; i < 4; i++)
      await intentar(servicio, CLAVE_MALA).catch(() => undefined);

    const error = await intentar(servicio, CLAVE_MALA).catch((e) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(423);
    expect(String(error.message)).toMatch(/temporal/i);
  });

  it('AC-12.3: el bloqueo no desactiva al usuario (no hay active=false en la base)', async () => {
    const { servicio, userRepository } = crearServicio();
    for (let i = 0; i < 5; i++)
      await intentar(servicio, CLAVE_MALA).catch(() => undefined);

    expect(userRepository.actualizar).not.toHaveBeenCalledWith(
      ID_USUARIO,
      expect.objectContaining({ active: false }),
    );
  });

  it('AC-12.3: con la clave correcta mientras dura el bloqueo sigue respondiendo 423', async () => {
    const { servicio } = crearServicio();
    for (let i = 0; i < 5; i++)
      await intentar(servicio, CLAVE_MALA).catch(() => undefined);
    validarClave.mockResolvedValue(true);

    const error = await intentar(servicio, CLAVE_CORRECTA).catch((e) => e);

    expect(error.getStatus()).toBe(423);
  });
});

describe('FR-12 unitario: AC-12.4 token de recuperación de un solo uso', () => {
  it('AC-12.4: un token ya usado responde 400 y no cambia la clave', async () => {
    const { servicio, userRepository, tokenService } = crearServicio();
    const dto: ChangePasswordDto = {
      email: EMAIL,
      token: 'token-usado',
      password: 'Nueva-Clave-3',
      confirm_password: 'Nueva-Clave-3',
    };

    const error = await servicio.changePassword(dto).catch((e) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getStatus()).toBe(400);
    expect(error.message).toBe(AuthMessagesError.USER_TOKEN_USED);
    expect(tokenService.updateToken).not.toHaveBeenCalled();
    expect(userRepository.update).not.toHaveBeenCalled();
  });
});

describe('FR-12 unitario: AC-12.2 respuestas sin datos de otros usuarios', () => {
  const cuentaConUsuario = {
    id: '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a',
    nombre: 'Caja',
    saldo: 100,
    saldoInicial: 100,
    moneda: 'ARS',
    tipo: 'Efectivo',
    usuario: {
      id: 'b1b2b3b4-0000-4000-8000-000000000000',
      email: 'otro@test.local',
      password: 'hash-secreto-otro',
      token: 'token-secreto-otro',
    },
  };

  const movimientoConUsuario = {
    id: '1a2b3c4d-0000-4000-8000-000000000000',
    tipo: 'Egreso',
    estado: 1,
    fecha: '2026-12-01',
    concepto: 'Super',
    movimiento: 100,
    categoria: { id: 'c0c0c0c0-0000-4000-8000-000000000000', nombre: 'Super' },
    cuenta: cuentaConUsuario,
    usuario: cuentaConUsuario.usuario,
  };

  const CLAVES_PROHIBIDAS = ['password', 'token', 'email'];
  const VALORES_PROHIBIDOS = [
    'otro@test.local',
    'hash-secreto-otro',
    'token-secreto-otro',
  ];

  const respuestas: Array<[string, ClassConstructor<object>, object]> = [
    ['cuenta', ResponseCuentaDto, cuentaConUsuario],
    ['movimiento', ResponseMovimientoDto, movimientoConUsuario],
  ];

  it.each(respuestas)(
    'AC-12.2: la respuesta de %s no contiene password, token ni email',
    (_nombre, clase, dato) => {
      const plano = instanceToPlain(
        plainToInstance(clase, dato, { excludeExtraneousValues: true }),
      );
      const texto = JSON.stringify(plano);

      for (const clave of CLAVES_PROHIBIDAS) {
        expect(texto).not.toContain(`"${clave}"`);
      }
      for (const valor of VALORES_PROHIBIDOS) {
        expect(texto).not.toContain(valor);
      }
    },
  );
});
