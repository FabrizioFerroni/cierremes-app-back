import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

type Campos = { code?: string; constraint?: string };

// Mensajes de los triggers de 005, 006 y 008. La app no siempre recibe el
// SQLSTATE en el error (el logger de la base lo mueve o lo pierde), así que el
// mensaje del trigger también identifica el caso.
const POR_MENSAJE: [RegExp, string][] = [
  [/^La cuenta está eliminada/, 'CM001'],
  [/^La categoría está (eliminada|archivada)/, 'CM006'],
  [/^La cuenta está archivada/, 'CM007'],
  [/^La fecha futura solo se permite/, 'CM008'],
  [/^La categoría no (corresponde al tipo|pertenece al usuario)/, 'CM009'],
];

/**
 * Errores de FR-03 (008) y de los triggers que tocan movimientos: son culpa
 * del pedido, no un fallo del servidor.
 */
export function errorDeMovimiento(error: unknown): HttpException | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  const driver = error.driverError as Error & Campos & { metadata?: Campos };
  const { message } = driver;
  const constraint = driver.constraint ?? driver.metadata?.constraint;
  const code =
    driver.code ??
    driver.metadata?.code ??
    POR_MENSAJE.find(([patron]) => patron.test(message ?? ''))?.[1];

  switch (code) {
    case 'CM001':
    case 'CM006':
    case 'CM007':
      return new ConflictException(message);
    case 'CM008':
    case 'CM009':
      return new BadRequestException(message);
    default:
  }
  if (
    (code === '23514' || code === undefined) &&
    (constraint ?? message ?? '').includes('ck_mov_contraparte')
  ) {
    return new BadRequestException(
      'La contraparte no puede estar vacía ni tener solo espacios',
    );
  }
  return undefined;
}
