import { Logger } from '@nestjs/common';
import { incluirUsuario, nivelLogs } from './nivel-logs';

export type MotivoCifrado =
  'formato' | 'ts_vencido' | 'nonce_repetido' | 'clave_no_valida';

type Evento =
  | { evento: 'login_ok'; usuario: string }
  | {
      evento: 'login_fallido';
      motivo:
        'credenciales_invalidas' | 'usuario_inactivo' | 'usuario_bloqueado';
    }
  | { evento: 'registro_ok' }
  | { evento: 'refresco_ok' }
  | { evento: 'refresco_fallido' }
  | { evento: 'cifrado_rechazado'; motivo: MotivoCifrado };

const loggers = {
  Auth: new Logger('Auth'),
  Cifrado: new Logger('Cifrado'),
};

/**
 * Deja una línea `evento=... motivo=...`. Los tipos solo admiten palabras fijas
 * y el id de usuario: no hay dónde pasar contraseñas, tokens ni contenido
 * descifrado (FR-20, cero exposición).
 */
export function registrarEvento(datos: Evento) {
  if (nivelLogs() === 'off') return;
  const partes = [`evento=${datos.evento}`];
  if ('motivo' in datos) partes.push(`motivo=${datos.motivo}`);
  if ('usuario' in datos && incluirUsuario()) {
    partes.push(`usuario=${datos.usuario}`);
  }
  const logger =
    datos.evento === 'cifrado_rechazado' ? loggers.Cifrado : loggers.Auth;
  const linea = partes.join(' ');
  if (datos.evento.endsWith('_ok')) logger.log(linea);
  else logger.warn(linea);
}
