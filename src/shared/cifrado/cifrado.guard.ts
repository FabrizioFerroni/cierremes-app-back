import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { CABECERA_CIFRADA, CIFRADO, ModoCifrado } from './cifrado.constants';
import { CifradoService } from './cifrado.service';

/**
 * Descifra X-Client-Data y lo deja como body antes de validar y de llegar al
 * controlador. Es un guard por endpoint para correr después de la sesión (401)
 * y antes de LocalGuard, que lee las credenciales del body.
 */
@Injectable()
export class CifradoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cifrado: CifradoService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const modo = this.reflector.get<ModoCifrado>(CIFRADO, context.getHandler());
    const req = context.switchToHttp().getRequest<Request>();
    const cabecera = req.headers[CABECERA_CIFRADA.toLowerCase()] as string;

    if (cabecera === undefined) {
      if (modo === 'siempre' || this.cifrado.altoImpactoObligatorio) {
        throw new BadRequestException('Solicitud no válida');
      }
      return true;
    }

    // Con cabecera cifrada no se admiten además datos en claro.
    if (Object.keys(req.body ?? {}).length > 0) {
      throw new BadRequestException('Solicitud no válida');
    }
    req.body = await this.cifrado.descifrar(cabecera);
    return true;
  }
}
