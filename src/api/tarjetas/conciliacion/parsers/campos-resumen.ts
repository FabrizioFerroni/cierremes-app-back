import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';

export const CABECERAS = ['fecha', 'comercio', 'monto'] as const;

export function normalizarFecha(texto: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  const latina = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  const partes = iso
    ? [iso[1], iso[2], iso[3]]
    : latina
      ? [latina[3], latina[2], latina[1]]
      : null;
  if (!partes) {
    throw new ArchivoResumenInvalidoError(`Fecha inválida: ${texto}`);
  }
  const [anio, mes, dia] = partes;
  const fecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  if (
    fecha.getUTCFullYear() !== Number(anio) ||
    fecha.getUTCMonth() !== Number(mes) - 1 ||
    fecha.getUTCDate() !== Number(dia)
  ) {
    throw new ArchivoResumenInvalidoError(`Fecha inexistente: ${texto}`);
  }
  return `${anio}-${mes}-${dia}`;
}

export function normalizarMonto(texto: string): number {
  if (!/^-?\d+(\.\d+)?$/.test(texto)) {
    throw new ArchivoResumenInvalidoError(`Monto inválido: ${texto}`);
  }
  return Number(texto);
}
