import { HttpException } from '@nestjs/common';

/** Bloqueo temporal del login: 423 con el tiempo de espera en segundos (Retry-After). */
export class LoginBloqueadoException extends HttpException {
  constructor(
    mensaje: string,
    readonly reintentarEnSegundos: number,
  ) {
    super(mensaje, 423);
  }
}
