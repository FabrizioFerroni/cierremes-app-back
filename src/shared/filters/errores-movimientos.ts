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

// CHECK de movimientos (008 y 009): el nombre de la restricción da el mensaje.
const RESTRICCIONES: [string, string][] = [
  [
    'ck_mov_transferencia_externa_contraparte',
    'Una transferencia externa exige contraparte',
  ],
  [
    'ck_mov_transferencia_coherente',
    'Una transferencia externa solo puede ser un egreso',
  ],
  [
    'ck_mov_transferencia_tipo',
    'transferencia_tipo debe ser "interna" o "externa"',
  ],
  [
    'ck_mov_contraparte',
    'La contraparte no puede estar vacía ni tener solo espacios',
  ],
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
  if (code === '23514' || code === undefined) {
    const texto = constraint ?? message ?? '';
    const regla = RESTRICCIONES.find(([nombre]) => texto.includes(nombre));
    if (regla) return new BadRequestException(regla[1]);
  }
  return undefined;
}
