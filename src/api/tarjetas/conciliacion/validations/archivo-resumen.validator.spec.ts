import { crearXlsxValido } from '../../../../../test/support/archivos-conciliacion';
import {
  detectarFormatoArchivo,
  LIMITE_TAMANO_ARCHIVO_BYTES,
  validarArchivoResumen,
} from './archivo-resumen.validator';
import {
  ArchivoResumenInvalidoError,
  ArchivoResumenTamanoError,
} from '../errors/archivo-resumen.errors';

// FR-15.4 (issue #74, sub-issue de #41). TDD: falla hasta que Larry implemente.
// Formatos permitidos: PDF, CSV y XLSX. El tipo se decide por el contenido, no solo por la extensión.
// Rechazos: tipo no permitido, extensión que no coincide con el contenido, archivo vacío o corrupto -> 400.
// Tamaño mayor al límite -> 413 (ArchivoResumenTamanoError). Límite: 5 MiB.

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\n');
const CSV = Buffer.from('fecha,comercio,monto\n2027-01-05,Super Norte,1000\n');
const EJECUTABLE = Buffer.from([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00,
]); // cabecera "MZ"
const ZIP_SIN_ESTRUCTURA = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.alloc(64, 0xff),
]);
let XLSX_VALIDO: Buffer;
beforeAll(async () => {
  XLSX_VALIDO = await crearXlsxValido();
});

describe('FR-15.4 validación del archivo de resumen', () => {
  it('el límite de tamaño es 5 MiB', () => {
    expect(LIMITE_TAMANO_ARCHIVO_BYTES).toBe(5 * 1024 * 1024);
  });

  describe('detectarFormatoArchivo (por contenido)', () => {
    it('reconoce PDF por su cabecera %PDF-', () => {
      expect(detectarFormatoArchivo(PDF)).toBe('pdf');
    });

    it('reconoce CSV como texto plano', () => {
      expect(detectarFormatoArchivo(CSV)).toBe('csv');
    });

    it('reconoce XLSX por la cabecera ZIP y su estructura interna', () => {
      expect(detectarFormatoArchivo(XLSX_VALIDO)).toBe('xlsx');
    });

    it('devuelve null para contenido que no es de un formato permitido', () => {
      expect(detectarFormatoArchivo(EJECUTABLE)).toBeNull();
    });
  });

  describe('validarArchivoResumen', () => {
    it('acepta un PDF, un CSV y un XLSX válidos', () => {
      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.pdf', buffer: PDF }),
      ).not.toThrow();
      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: CSV }),
      ).not.toThrow();
      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.xlsx', buffer: XLSX_VALIDO }),
      ).not.toThrow();
    });

    it('rechaza un ejecutable con extensión .csv (tipo no permitido, 400)', () => {
      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: EJECUTABLE }),
      ).toThrow(ArchivoResumenInvalidoError);
    });

    it('rechaza un PDF renombrado como .csv (la extensión no coincide con el contenido)', () => {
      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: PDF }),
      ).toThrow(ArchivoResumenInvalidoError);
    });

    it('rechaza un archivo vacío', () => {
      expect(() =>
        validarArchivoResumen({
          nombre: 'resumen.csv',
          buffer: Buffer.alloc(0),
        }),
      ).toThrow(ArchivoResumenInvalidoError);
    });

    it('rechaza un XLSX corrupto (cabecera ZIP sin estructura válida)', () => {
      expect(() =>
        validarArchivoResumen({
          nombre: 'resumen.xlsx',
          buffer: ZIP_SIN_ESTRUCTURA,
        }),
      ).toThrow(ArchivoResumenInvalidoError);
    });

    it('rechaza un CSV corrupto (bytes nulos en el texto)', () => {
      const corrupto = Buffer.from(
        'fecha,comercio,monto\n\u0000\u0000\u0000,,\n',
      );

      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: corrupto }),
      ).toThrow(ArchivoResumenInvalidoError);
    });

    it('rechaza un archivo mayor al límite con 413 (ArchivoResumenTamanoError)', () => {
      const demasiado = Buffer.alloc(LIMITE_TAMANO_ARCHIVO_BYTES + 1, 0x61);

      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: demasiado }),
      ).toThrow(ArchivoResumenTamanoError);
    });

    it('no rechaza por tamaño un archivo exactamente igual al límite', () => {
      const justo = Buffer.concat([
        CSV,
        Buffer.alloc(LIMITE_TAMANO_ARCHIVO_BYTES - CSV.length, 0x0a),
      ]);

      expect(() =>
        validarArchivoResumen({ nombre: 'resumen.csv', buffer: justo }),
      ).not.toThrow(ArchivoResumenTamanoError);
    });
  });
});
