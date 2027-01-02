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
  [/^Una transferencia interna debe tener exactamente/, 'CM010'],
  [
    /^(El grupo de transferencia interna|Las dos patas de una transferencia|Las cuentas de origen y destino)/,
    'CM011',
  ],
  [
    /^(La transferencia interna debe usar|La categoría de sistema Transferencia solo)/,
    'CM012',
  ],
  [
    /^(Las categorías de sistema|No se puede cambiar (la clave|el tipo) de una categoría de sistema|No se puede convertir una categoría común)/,
    'CM013',
  ],
  [
    /^(Un movimiento generado por un recurrente|La fecha del movimiento debe coincidir con la ocurrencia|No se puede cambiar el recurrente)/,
    'CM015',
  ],
  [/^La moneda del movimiento debe coincidir/, 'CM020'],
  [
    /^(El tipo de cambio solo corresponde|La moneda base del tipo de cambio)/,
    'CM021',
  ],
  [/^La zona horaria debe ser un nombre IANA/, 'CM022'],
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
    'ck_mov_alias_cbu_externa',
    'El alias/CBU solo se admite en una transferencia externa',
  ],
  [
    'ck_mov_alias_cbu',
    'El alias/CBU no puede estar vacío ni tener solo espacios',
  ],
  [
    'ck_mov_transferencia_interna_id',
    'Una transferencia interna se crea con POST /transferencias',
  ],
  [
    'ck_mov_transferencia_id_solo_interna',
    'transferencia_id solo corresponde a una transferencia interna',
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
    case 'CM010':
    case 'CM013':
    case 'CM027':
    case 'CM028':
    case 'CM032':
    case 'CM035':
      return new ConflictException(message);
    case 'CM008':
    case 'CM009':
    case 'CM011':
    case 'CM012':
    case 'CM015':
    case 'CM016':
    case 'CM017':
    case 'CM020':
    case 'CM021':
    case 'CM022':
    case 'CM023':
    case 'CM024':
    case 'CM025':
    case 'CM026':
    case 'CM029':
    case 'CM033':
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
