import * as ExcelJS from 'exceljs';
import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';
import { LineaResumen } from '../types/conciliacion.type';
import { CABECERAS, normalizarFecha, normalizarMonto } from './campos-resumen';

/** Texto de una celda; las fechas reales se pasan a AAAA-MM-DD en UTC. */
function textoDeCelda(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === 'object') {
    if ('result' in valor)
      return textoDeCelda(valor.result as ExcelJS.CellValue);
    if ('richText' in valor) return valor.richText.map((r) => r.text).join('');
    if ('text' in valor) return String(valor.text);
    return '';
  }
  return String(valor).trim();
}

/** Lee solo la hoja 1; misma estructura que el CSV (fecha, comercio, monto). */
export async function parsearXlsxResumen(
  buffer: Buffer,
): Promise<LineaResumen[]> {
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new ArchivoResumenInvalidoError('El archivo XLSX está dañado');
  }
  const hoja = libro.worksheets[0];
  if (!hoja) {
    throw new ArchivoResumenInvalidoError('El archivo no tiene hojas');
  }
  const cabecera = (hoja.getRow(1).values as ExcelJS.CellValue[]).map((v) =>
    textoDeCelda(v).toLowerCase(),
  );
  const posicion = CABECERAS.map((nombre) => cabecera.indexOf(nombre));
  if (posicion.some((indice) => indice < 0)) {
    throw new ArchivoResumenInvalidoError(
      'La cabecera debe incluir fecha, comercio y monto',
    );
  }
  const [iFecha, iComercio, iMonto] = posicion;
  const lineas: LineaResumen[] = [];
  hoja.eachRow((fila, numero) => {
    if (numero === 1) return;
    const celdas = fila.values as ExcelJS.CellValue[];
    const textos = [iFecha, iComercio, iMonto].map((i) =>
      textoDeCelda(celdas[i]),
    );
    if (textos.every((t) => t === '')) return;
    lineas.push({
      fecha: normalizarFecha(textos[0]),
      comercio: textos[1],
      monto: normalizarMonto(textos[2]),
    });
  });
  return lineas;
}
