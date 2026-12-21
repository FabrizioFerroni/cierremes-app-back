import { ArgumentsHost, Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CustomExceptionFilter } from './exceptions.filter';

// FR-03 (issue #34): mapeo de los errores de 008 a HTTP. Escritas antes del
// código: hoy el filtro no reconoce CM007, CM008, CM009 ni la restricción de
// contraparte, así que responde 500.

const responder = (error: Error) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ url: '/api/v1/movimientos' }),
    }),
  } as unknown as ArgumentsHost;
  new CustomExceptionFilter().catch(error as never, host);
  return {
    status: res.status.mock.calls[0][0],
    body: res.json.mock.calls[0][0],
  };
};

const fallo = (code: string, message: string, constraint?: string) =>
  new QueryFailedError('INSERT INTO movimientos ...', [], {
    code,
    message,
    constraint,
  } as never);

describe('CustomExceptionFilter: errores de movimientos (FR-03)', () => {
  beforeAll(() => jest.spyOn(Logger.prototype, 'error').mockImplementation());
  afterAll(() => jest.restoreAllMocks());

  it('CM007 (cuenta archivada) responde 409 con el mensaje de la base', () => {
    const { status, body } = responder(
      fallo('CM007', 'La cuenta está archivada: no admite movimientos nuevos'),
    );
    expect(status).toBe(409);
    expect(body.message.message).toMatch(/archivada/);
  });

  it('CM008 (fecha futura con Pagado) responde 400', () => {
    const { status, body } = responder(
      fallo('CM008', 'La fecha futura solo se permite con estado Pendiente'),
    );
    expect(status).toBe(400);
    expect(body.message.message).toMatch(/Pendiente/);
  });

  it('CM009 (categoría de otro tipo o usuario) responde 400 con mensaje', () => {
    const { status, body } = responder(
      fallo('CM009', 'La categoría no corresponde al tipo del movimiento'),
    );
    expect(status).toBe(400);
    expect(body.message.message).toMatch(/categoría/);
  });

  it('23514 de ck_mov_contraparte responde 400 indicando la contraparte', () => {
    const { status, body } = responder(
      fallo(
        '23514',
        'new row for relation "movimientos" violates check constraint "ck_mov_contraparte"',
        'ck_mov_contraparte',
      ),
    );
    expect(status).toBe(400);
    expect(body.message.message).toMatch(/contraparte/i);
  });

  it('un error de la base sin código propio sigue siendo 500', () => {
    const { status } = responder(fallo('XX000', 'error interno'));
    expect(status).toBe(500);
  });
});
