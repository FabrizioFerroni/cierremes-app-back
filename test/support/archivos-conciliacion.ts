import { Workbook } from 'exceljs';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const CABECERA = 'fecha,comercio,monto\n';

/** Archivos de ejemplo de la conciliación: se generan en runtime, no se versionan. */
const ARCHIVOS_TEXTO: Record<string, string | Buffer> = {
  'resumen-coincide.csv': `${CABECERA}2027-01-05,Super Norte,1000\n2027-01-07,Farmacia,250.5\n`,
  'resumen-faltante-en-sistema.csv': `${CABECERA}2027-01-05,Super Norte,1000\n2027-01-07,Farmacia,250.5\n`,
  'resumen-faltante-en-resumen.csv': `${CABECERA}2027-01-05,Super Norte,1000\n2027-01-07,Farmacia,250.5\n`,
  'resumen-monto-distinto.csv': `${CABECERA}2027-01-05,Super Norte,1005\n`,
  'resumen-fecha-distinta.csv': `${CABECERA}2027-01-06,Super Norte,1000\n`,
  'resumen-cuota.csv': `${CABECERA}2027-01-05,Heladera 1/3,1000\n`,
  'resumen-vacio.csv': '',
  'resumen-corrupto.csv': Buffer.from(`${CABECERA}\u0000\u0000\u0000,,\n`),
  // Cabecera "MZ" de un ejecutable.
  'no-permitido.csv': Buffer.from([
    0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00,
  ]),
  // PDF mínimo: solo la firma %PDF-.
  'resumen-pdf.pdf': '%PDF-1.4\n%%EOF\n',
};

export async function crearXlsxValido(): Promise<Buffer> {
  const libro = new Workbook();
  const hoja = libro.addWorksheet('Resumen');
  hoja.addRow(['fecha', 'comercio', 'monto']);
  hoja.addRow(['2027-01-05', 'Super Norte', 1000]);
  hoja.addRow(['2027-01-07', 'Farmacia', 250.5]);
  return Buffer.from(await libro.xlsx.writeBuffer());
}

/** Crea un directorio temporal con todos los archivos de ejemplo y devuelve su ruta. */
export async function crearDirectorioArchivos(): Promise<string> {
  const directorio = mkdtempSync(join(tmpdir(), 'conciliacion-ejemplos-'));
  for (const [nombre, contenido] of Object.entries(ARCHIVOS_TEXTO)) {
    writeFileSync(join(directorio, nombre), contenido);
  }
  writeFileSync(
    join(directorio, 'resumen-valido.xlsx'),
    await crearXlsxValido(),
  );
  return directorio;
}

export function borrarDirectorioArchivos(directorio: string): void {
  rmSync(directorio, { recursive: true, force: true });
}
