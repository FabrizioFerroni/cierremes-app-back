import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';
import { LineaResumen } from '../types/conciliacion.type';
import { CABECERAS, normalizarFecha, normalizarMonto } from './campos-resumen';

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
