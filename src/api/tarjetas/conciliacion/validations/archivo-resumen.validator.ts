import {
  ArchivoResumenInvalidoError,
  ArchivoResumenTamanoError,
} from '../errors/archivo-resumen.errors';
import { FormatoArchivoResumen } from '../types/conciliacion.type';

export const LIMITE_TAMANO_ARCHIVO_BYTES = 5 * 1024 * 1024;

const EXTENSIONES: Record<string, FormatoArchivoResumen> = {
  pdf: 'pdf',
  csv: 'csv',
  xlsx: 'xlsx',
};

const esZip = (buffer: Buffer): boolean =>
  buffer.length >= 4 &&
  buffer[0] === 0x50 &&
  buffer[1] === 0x4b &&
  buffer[2] === 0x03 &&
  buffer[3] === 0x04;

const esTextoPlano = (buffer: Buffer): boolean =>
  !buffer.some((byte) => byte < 0x09 || (byte > 0x0d && byte < 0x20));

export function detectarFormatoArchivo(
  buffer: Buffer,
): FormatoArchivoResumen | null {
  if (buffer.length === 0) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (esZip(buffer)) {
    const contenido = buffer.toString('latin1');
    return contenido.includes('[Content_Types].xml') &&
      contenido.includes('xl/workbook.xml')
      ? 'xlsx'
      : null;
  }
  return esTextoPlano(buffer) ? 'csv' : null;
}

export function validarArchivoResumen(archivo: {
  nombre: string;
  buffer: Buffer;
}): FormatoArchivoResumen {
  if (archivo.buffer.length > LIMITE_TAMANO_ARCHIVO_BYTES) {
    throw new ArchivoResumenTamanoError(
      'El archivo supera el tamaño máximo de 5 MiB',
    );
  }
  if (archivo.buffer.length === 0) {
    throw new ArchivoResumenInvalidoError('El archivo está vacío');
  }
  const extension = archivo.nombre.split('.').pop()?.toLowerCase() ?? '';
  const esperado = EXTENSIONES[extension];
  if (!esperado) {
    throw new ArchivoResumenInvalidoError(
      'Tipo de archivo no permitido. Usá PDF, CSV o XLSX',
    );
  }
  const detectado = detectarFormatoArchivo(archivo.buffer);
  if (!detectado) {
    throw new ArchivoResumenInvalidoError(
      'El archivo está dañado o su tipo no está permitido',
    );
  }
  if (detectado !== esperado) {
    throw new ArchivoResumenInvalidoError(
      'La extensión del archivo no coincide con su contenido',
    );
  }
  return detectado;
}
