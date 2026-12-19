import { ArgumentsHost, Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CustomExceptionFilter } from './exceptions.filter';

const responder = (error: Error) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ url: '/api/v1/cuentas/x' }),
    }),
  } as unknown as ArgumentsHost;
  new CustomExceptionFilter().catch(error as never, host);
  return {
    status: res.status.mock.calls[0][0],
    body: res.json.mock.calls[0][0],
  };
};

const fallo = (code: string, message: string) =>
  new QueryFailedError('UPDATE ...', [], { code, message } as never);

describe('CustomExceptionFilter: errores de los triggers de cuentas', () => {
  beforeAll(() => jest.spyOn(Logger.prototype, 'error').mockImplementation());
  afterAll(() => jest.restoreAllMocks());

  it('CM001 responde 409 con el mensaje de la base', () => {
    const { status, body } = responder(
      fallo('CM001', 'La cuenta está eliminada'),
    );
    expect(status).toBe(409);
    expect(body.message.message).toBe('La cuenta está eliminada');
  });

  it('CM002 responde 409 con el mensaje de ACCOUNT_HAS_MOVEMENTS', () => {
    const { status, body } = responder(fallo('CM002', 'texto del trigger'));
    expect(status).toBe(409);
    expect(body.message.message).toBe(
      'No se puede eliminar una cuenta con movimientos. Archivala para conservar su historial.',
    );
  });

  it('lee el código aunque el logger haya movido los campos a metadata', () => {
    const error = new QueryFailedError('UPDATE ...', [], {
      message: 'La cuenta está eliminada',
      metadata: { code: 'CM001' },
    } as never);
    expect(responder(error).status).toBe(409);
  });

  it('cualquier otro código sigue dando 500', () => {
    expect(responder(fallo('23505', 'duplicado')).status).toBe(500);
  });

  it('un error con code CM001 que no es de la base sigue dando 500', () => {
    const error = Object.assign(new Error('x'), {
      driverError: { code: 'CM001' },
    });
    expect(responder(error).status).toBe(500);
  });
});
