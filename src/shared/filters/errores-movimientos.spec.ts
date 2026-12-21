import { BadRequestException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { errorDeMovimiento } from './errores-movimientos';

const fallo = (driver: object) =>
  new QueryFailedError('INSERT', [], driver as Error);

describe('errorDeMovimiento: restricciones de transferencias (23514)', () => {
  it.each([
    ['ck_mov_transferencia_externa_contraparte', /exige contraparte/],
    ['ck_mov_transferencia_coherente', /solo puede ser un egreso/],
    ['ck_mov_transferencia_tipo', /interna.*externa/],
    ['ck_mov_contraparte', /vacía ni tener solo espacios/],
  ])('%s se responde 400', (constraint, mensaje) => {
    const error = errorDeMovimiento(
      fallo({ code: '23514', constraint, message: `viola ${constraint}` }),
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error?.message).toMatch(mensaje);
  });

  it('identifica la restricción por el mensaje si no llega el nombre', () => {
    const error = errorDeMovimiento(
      fallo({ message: 'viola ck_mov_transferencia_coherente' }),
    );
    expect(error).toBeInstanceOf(BadRequestException);
  });

  it('otras restricciones no se mapean', () => {
    expect(
      errorDeMovimiento(fallo({ code: '23514', constraint: 'ck_otra' })),
    ).toBeUndefined();
  });
});
