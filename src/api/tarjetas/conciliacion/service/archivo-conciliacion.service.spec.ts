import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ArchivoConciliacionService } from './archivo-conciliacion.service';
import { ArchivoConciliacionRepositorio } from '../repository/archivo-conciliacion.repository';

// FR-15.4 (issue #74, sub-issue de #41). TDD: falla hasta que Larry implemente.
// Regla de retención: el archivo del resumen se guarda en disco local solo 24 h.
// Pasadas las 24 h se borra del disco y la base deja de guardar su ruta (archivo_ruta = NULL).
// La base nunca guarda el contenido del archivo (ver el e2e de conciliación).

const HORA = 60 * 60 * 1000;
const RETENCION = 24 * HORA;

type Fila = {
  id: string;
  ruta: string;
  creadaEn: Date;
  eliminadoEn: Date | null;
};

function repositorioFalso(filas: Fila[]): ArchivoConciliacionRepositorio & {
  filas: Fila[];
} {
  return {
    filas,
    async listarArchivosVigentes() {
      return filas
        .filter((f) => f.eliminadoEn === null)
        .map(({ id, ruta, creadaEn }) => ({ id, ruta, creadaEn }));
    },
    async marcarArchivoEliminado(id: string, eliminadoEn: Date) {
      const fila = filas.find((f) => f.id === id);
      if (fila) {
        fila.ruta = null;
        fila.eliminadoEn = eliminadoEn;
      }
    },
  } as ArchivoConciliacionRepositorio & { filas: Fila[] };
}

describe('FR-15.4 retención de 24 h del archivo de conciliación', () => {
  let directorio: string;

  beforeEach(() => {
    directorio = mkdtempSync(join(tmpdir(), 'conciliacion-test-'));
  });

  afterEach(() => {
    rmSync(directorio, { recursive: true, force: true });
  });

  it('guarda el archivo en el directorio configurado y devuelve su ruta', async () => {
    const repo = repositorioFalso([]);
    const servicio = new ArchivoConciliacionService(repo, directorio);

    const ruta = await servicio.guardar(
      Buffer.from('fecha,comercio,monto\n'),
      new Date(),
    );

    expect(ruta.startsWith(directorio)).toBe(true);
    expect(readFileSync(ruta, 'utf8')).toBe('fecha,comercio,monto\n');
  });

  it('borra del disco el archivo de más de 24 h y limpia su ruta en la base', async () => {
    const ahora = new Date('2027-01-10T12:00:00Z');
    const ruta = join(directorio, 'vencido.csv');
    writeFileSync(ruta, 'x');
    const repo = repositorioFalso([
      {
        id: 'vencido',
        ruta,
        creadaEn: new Date(ahora.getTime() - RETENCION - 1000),
        eliminadoEn: null,
      },
    ]);
    const servicio = new ArchivoConciliacionService(repo, directorio);

    const borrados = await servicio.purgarVencidos(ahora);

    expect(borrados).toBe(1);
    expect(existsSync(ruta)).toBe(false);
    expect(repo.filas[0].ruta).toBeNull();
    expect(repo.filas[0].eliminadoEn).toEqual(ahora);
  });

  it('a las 24 h exactas el archivo ya se borra', async () => {
    const ahora = new Date('2027-01-10T12:00:00Z');
    const ruta = join(directorio, 'justo.csv');
    writeFileSync(ruta, 'x');
    const repo = repositorioFalso([
      {
        id: 'justo',
        ruta,
        creadaEn: new Date(ahora.getTime() - RETENCION),
        eliminadoEn: null,
      },
    ]);
    const servicio = new ArchivoConciliacionService(repo, directorio);

    expect(await servicio.purgarVencidos(ahora)).toBe(1);
    expect(existsSync(ruta)).toBe(false);
  });

  it('a las 23 h 59 min el archivo todavía se conserva', async () => {
    const ahora = new Date('2027-01-10T12:00:00Z');
    const ruta = join(directorio, 'vigente.csv');
    writeFileSync(ruta, 'x');
    const repo = repositorioFalso([
      {
        id: 'vigente',
        ruta,
        creadaEn: new Date(ahora.getTime() - RETENCION + 60 * 1000),
        eliminadoEn: null,
      },
    ]);
    const servicio = new ArchivoConciliacionService(repo, directorio);

    expect(await servicio.purgarVencidos(ahora)).toBe(0);
    expect(existsSync(ruta)).toBe(true);
    expect(repo.filas[0].ruta).toBe(ruta);
  });

  it('si el archivo ya no existe en disco, igual limpia la base y no falla', async () => {
    const ahora = new Date('2027-01-10T12:00:00Z');
    const repo = repositorioFalso([
      {
        id: 'perdido',
        ruta: join(directorio, 'no-existe.csv'),
        creadaEn: new Date(ahora.getTime() - 2 * RETENCION),
        eliminadoEn: null,
      },
    ]);
    const servicio = new ArchivoConciliacionService(repo, directorio);

    await expect(servicio.purgarVencidos(ahora)).resolves.toBe(1);
    expect(repo.filas[0].ruta).toBeNull();
  });
});
