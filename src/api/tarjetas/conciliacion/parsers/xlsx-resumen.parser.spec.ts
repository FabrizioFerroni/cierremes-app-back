import { readFileSync } from 'fs';
import { join } from 'path';
import * as ExcelJS from 'exceljs';
import { parsearXlsxResumen } from './xlsx-resumen.parser';
import { ArchivoResumenInvalidoError } from '../errors/archivo-resumen.errors';

// FR-15.4 (#74): XLSX con la misma estructura que el CSV, solo la hoja 1.
// Cabecera obligatoria fecha, comercio, monto (cualquier orden y mayúsculas).

async function libro(
  filas: unknown[][],
  segundaHoja?: unknown[][],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const hoja = wb.addWorksheet('Resumen');
  filas.forEach((f) => hoja.addRow(f));
  if (segundaHoja) {
    const otra = wb.addWorksheet('Otra');
    segundaHoja.forEach((f) => otra.addRow(f));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('FR-15.4 parser XLSX del resumen', () => {
  it('lee el archivo de ejemplo de la hoja 1', async () => {
    const buffer = readFileSync(
      join(process.cwd(), 'test/fixtures/conciliacion/resumen-valido.xlsx'),
    );

    await expect(parsearXlsxResumen(buffer)).resolves.toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
      { fecha: '2027-01-07', comercio: 'Farmacia', monto: 250.5 },
    ]);
  });

  it('acepta celdas de fecha reales y la cabecera en otro orden', async () => {
    const buffer = await libro([
      ['Monto', 'Fecha', 'Comercio'],
      [1000, new Date(Date.UTC(2027, 0, 5)), 'Super Norte'],
    ]);

    await expect(parsearXlsxResumen(buffer)).resolves.toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
    ]);
  });

  it('lee solo la hoja 1 e ignora filas vacías', async () => {
    const buffer = await libro(
      [['fecha', 'comercio', 'monto'], ['05/01/2027', 'Super Norte', 1000], []],
      [
        ['fecha', 'comercio', 'monto'],
        ['2027-01-09', 'Otra', 5],
      ],
    );

    await expect(parsearXlsxResumen(buffer)).resolves.toEqual([
      { fecha: '2027-01-05', comercio: 'Super Norte', monto: 1000 },
    ]);
  });

  it('rechaza un archivo sin la columna monto (400)', async () => {
    const buffer = await libro([
      ['fecha', 'comercio'],
      ['2027-01-05', 'Super'],
    ]);

    await expect(parsearXlsxResumen(buffer)).rejects.toThrow(
      ArchivoResumenInvalidoError,
    );
  });

  it('rechaza un monto no numérico y una fecha inexistente (400)', async () => {
    const monto = await libro([
      ['fecha', 'comercio', 'monto'],
      ['2027-01-05', 'Super', 'abc'],
    ]);
    const fecha = await libro([
      ['fecha', 'comercio', 'monto'],
      ['2027-13-45', 'Super', 100],
    ]);

    await expect(parsearXlsxResumen(monto)).rejects.toThrow(
      ArchivoResumenInvalidoError,
    );
    await expect(parsearXlsxResumen(fecha)).rejects.toThrow(
      ArchivoResumenInvalidoError,
    );
  });

  it('rechaza un archivo corrupto (400)', async () => {
    const corrupto = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.alloc(64, 0xff),
    ]);

    await expect(parsearXlsxResumen(corrupto)).rejects.toThrow(
      ArchivoResumenInvalidoError,
    );
  });
});
