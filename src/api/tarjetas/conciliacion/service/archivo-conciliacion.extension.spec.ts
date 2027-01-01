import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  borrarDirectorioArchivos,
  crearDirectorioArchivos,
} from '../../../../../test/support/archivos-conciliacion';
import { ArchivoConciliacionRepositorio } from '../repository/archivo-conciliacion.repository';
import { ArchivoConciliacionService } from './archivo-conciliacion.service';

let FIXTURES: string;
beforeAll(async () => {
  FIXTURES = await crearDirectorioArchivos();
});
afterAll(() => borrarDirectorioArchivos(FIXTURES));

describe('ArchivoConciliacionService - extensión del archivo guardado', () => {
  let directorio: string;
  const repo: ArchivoConciliacionRepositorio = {
    listarArchivosVigentes: async () => [],
    marcarArchivoEliminado: async () => undefined,
  };

  beforeEach(() => {
    directorio = mkdtempSync(join(tmpdir(), 'conc-ext-'));
  });

  afterEach(() => {
    rmSync(directorio, { recursive: true, force: true });
  });

  it.each([
    ['resumen-coincide.csv', '.csv'],
    ['resumen-valido.xlsx', '.xlsx'],
    ['resumen-pdf.pdf', '.pdf'],
  ])(
    'la ruta de %s termina en %s según el contenido',
    async (fixture, extension) => {
      const servicio = new ArchivoConciliacionService(repo, directorio);
      const buffer = readFileSync(join(FIXTURES, fixture));

      const ruta = await servicio.guardar(buffer, new Date());

      expect(ruta.startsWith(directorio)).toBe(true);
      expect(ruta.endsWith(extension)).toBe(true);
      expect(readFileSync(ruta).equals(buffer)).toBe(true);
    },
  );

  it('la extensión no depende del nombre original: contenido csv termina en .csv', async () => {
    const servicio = new ArchivoConciliacionService(repo, directorio);

    const ruta = await servicio.guardar(
      Buffer.from('fecha,comercio,monto\n'),
      new Date(),
    );

    expect(ruta.endsWith('.csv')).toBe(true);
  });
});
