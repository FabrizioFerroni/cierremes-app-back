import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { incluirUsuario, peticionesActivas } from './nivel-logs';

/**
 * Una línea por petición: método, ruta, código, duración y usuario.
 * La ruta es la plantilla (`/auth/verificar/:token`), no la URL real: así no
 * salen tokens ni ids. Sin query, body ni cabeceras.
 */
@Injectable()
export class PeticionesMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Peticion');

  use(req: Request, res: Response, next: NextFunction) {
    if (!peticionesActivas()) return next();
    const inicio = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Math.round(Number(process.hrtime.bigint() - inicio) / 1e6);
      const usuario = (req as Request & { user?: { id?: string } }).user?.id;
      const linea = [
        req.method,
        req.route?.path ?? '(sin ruta)',
        res.statusCode,
        `${ms}ms`,
        ...(usuario && incluirUsuario() ? [`usuario=${usuario}`] : []),
      ].join(' ');
      if (res.statusCode >= 500) this.logger.error(linea);
      else if (res.statusCode >= 400) this.logger.warn(linea);
      else this.logger.log(linea);
    });
    next();
  }
}
