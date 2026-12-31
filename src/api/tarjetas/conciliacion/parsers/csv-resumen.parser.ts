import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';
import { LineaResumen } from '../types/conciliacion.type';

const CABECERAS = ['fecha', 'comercio', 'monto'] as const;

function dividir(linea: string, separador: string): string[] {
  const campos: string[] = [];
  let actual = '';
  let entreComillas = false;
  for (const caracter of linea) {
    if (caracter === '"') {
      entreComillas = !entreComillas;
    } else if (caracter === separador && !entreComillas) {
      campos.push(actual.trim());
      actual = '';
    } else {
      actual += caracter;
    }
  }
  campos.push(actual.trim());
  return campos;
}

function normalizarFecha(texto: string): string {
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

function normalizarMonto(texto: string): number {
  if (!/^-?\d+(\.\d+)?$/.test(texto)) {
    throw new ArchivoResumenInvalidoError(`Monto inválido: ${texto}`);
  }
  return Number(texto);
}

export function parsearCsvResumen(buffer: Buffer): LineaResumen[] {
  const filas = buffer
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((fila) => fila.trim() !== '');
  if (filas.length === 0) {
    throw new ArchivoResumenInvalidoError('El archivo está vacío');
  }
  const separador = filas[0].includes(';') ? ';' : ',';
  const cabecera = dividir(filas[0], separador).map((c) => c.toLowerCase());
  const posicion = CABECERAS.map((nombre) => cabecera.indexOf(nombre));
  if (posicion.some((indice) => indice < 0)) {
    throw new ArchivoResumenInvalidoError(
      'La cabecera debe incluir fecha, comercio y monto',
    );
  }
  const [iFecha, iComercio, iMonto] = posicion;
  return filas.slice(1).map((fila) => {
    const campos = dividir(fila, separador);
    return {
      fecha: normalizarFecha(campos[iFecha] ?? ''),
      comercio: campos[iComercio] ?? '',
      monto: normalizarMonto(campos[iMonto] ?? ''),
    };
  });
}
