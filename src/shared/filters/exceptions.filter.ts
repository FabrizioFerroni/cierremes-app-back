import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { CategoriaErrorMensaje } from '../../api/categorias/messages/categoria.message';
import { CuentaErrorMensaje } from '../../api/cuentas/messages/cuenta.message';
import { ApiRoutes } from '@utils/index';
import { registrarRechazo } from '../registro/eventos-datos';
import { errorDeMovimiento } from './errores-movimientos';
import { LoginBloqueadoException } from '../../auth/errors/login-bloqueado.exception';
import { MessagesError } from '../utils/messages/errors/messages.errors';

/** Errores propios de los triggers (005 y 006): código → excepción HTTP. */
const DE_TRIGGER = {
  CM001: ConflictException,
  CM003: BadRequestException,
  CM004: ConflictException,
  CM005: BadRequestException,
  CM006: ConflictException,
  CM018: BadRequestException,
  CM019: ConflictException,
};

/**
 * Errores de la base que son culpa del pedido y no un fallo del servidor. Del
 * 23505 no se reenvía el texto del motor: trae los valores.
 */
function errorDeDatos(error: unknown): HttpException | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  // El logger de la base (winston, format.metadata) mueve los campos del error
  // del driver a `metadata`, así que el código puede estar en cualquiera.
  type Campos = { code?: string; constraint?: string };
  const driver = error.driverError as Error & Campos & { metadata?: Campos };
  const code = driver.code ?? driver.metadata?.code;
  const constraint = driver.constraint ?? driver.metadata?.constraint;

  if (code in DE_TRIGGER) return new DE_TRIGGER[code](driver.message);
  if (code === 'CM002') {
    return new ConflictException(CuentaErrorMensaje.ACCOUNT_HAS_MOVEMENTS);
  }
  if (code === '23505') {
    return new ConflictException(
      constraint === 'uq_categorias_nombre_usuario'
        ? CategoriaErrorMensaje.CATEGORY_NOMBRE_EXIST
        : MessagesError.DUPLICATE,
    );
  }
  // Cambiar el tipo de una categoría con padre o con subcategorías.
  if (code === '23503' && constraint === 'fk_categorias_padre') {
    return new BadRequestException(
      CategoriaErrorMensaje.CATEGORY_TYPE_HIERARCHY,
    );
  }
  return undefined;
}

@Catch()
export class CustomExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(CustomExceptionFilter.name);

  catch(error: HttpException, host: ArgumentsHost) {
    const exception = errorDeDatos(error) ?? errorDeMovimiento(error) ?? error;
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

      if (exception instanceof LoginBloqueadoException) {
        response.setHeader(
          'Retry-After',
          String(exception.reintentarEnSegundos),
        );
      }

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
