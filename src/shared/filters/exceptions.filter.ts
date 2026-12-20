import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CuentaErrorMensaje } from '../../api/cuentas/messages/cuenta.message';
import { ApiRoutes } from '@utils/index';
import { registrarRechazo } from '../registro/eventos-datos';
import { errorDeMovimiento } from './errores-movimientos';
import { MessagesError } from '../utils/messages/errors/messages.errors';

/**
 * Errores de los triggers de 005 (carrera entre borrar una cuenta y cargarle
 * movimientos): son un conflicto, no un fallo del servidor.
 */
function conflictoDeCuenta(error: unknown): ConflictException | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  // El logger de la base (winston, format.metadata) mueve los campos del error
  // del driver a `metadata`, así que el código puede estar en cualquiera.
  const driver = error.driverError as Error & {
    code?: string;
    metadata?: { code?: string };
  };
  const code = driver.code ?? driver.metadata?.code;
  const { message } = driver;
  if (code === 'CM001') return new ConflictException(message);
  if (code === 'CM002') {
    return new ConflictException(CuentaErrorMensaje.ACCOUNT_HAS_MOVEMENTS);
  }
  return undefined;
}

@Catch()
export class CustomExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(CustomExceptionFilter.name);

  catch(error: HttpException, host: ArgumentsHost) {
    const exception =
      conflictoDeCuenta(error) ?? errorDeMovimiento(error) ?? error;
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();
    const entorno = process.env.NODE_ENV;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();

      if (
        request.url === ApiRoutes.BASE_PATH &&
        status === HttpStatus.NOT_FOUND
      ) {
        return response.redirect('/');
      }

      const resp_ = resp as { message?: unknown };
      const usuario = request.user?.id;
      if (status === HttpStatus.BAD_REQUEST && Array.isArray(resp_?.message)) {
        registrarRechazo('validacion', usuario);
      } else if (
        status === HttpStatus.UNAUTHORIZED ||
        status === HttpStatus.FORBIDDEN
      ) {
        registrarRechazo('permiso', usuario);
      } else if (status === HttpStatus.NOT_FOUND) {
        registrarRechazo('no_encontrado', usuario);
      }

      const message =
        status === HttpStatus.TOO_MANY_REQUESTS
          ? MessagesError.TOO_MANY_REQUESTS
          : exception.message;

      const body = {
        messageException: message,
        message: resp,
        path: request.url,
        status_code: status,
        timestamp: new Date().toISOString(),
      };

      return response.status(status).json(body);
    } else {
      // Solo mensaje y traza: el objeto entero trae los valores de la consulta.
      const { message: detalle, stack } = exception as Error;
      this.logger.error(detalle, stack);

      return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        status_code: HttpStatus.INTERNAL_SERVER_ERROR,
        message: MessagesError.INTERNAL_EXCEPTION,
        messageServer: entorno === 'development' ? detalle : null,
        timestamp: new Date().toISOString(),
        path: request.url,
      });
    }
  }
}
