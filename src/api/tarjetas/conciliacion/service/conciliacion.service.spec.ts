import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { TarjetaInterfaceRepository } from '../../repository/tarjeta.interface.repository';
import { ConciliacionInterfaceRepository } from '../repository/conciliacion.interface.repository';
import { ArchivoConciliacionService } from './archivo-conciliacion.service';
import { ConciliacionService } from './conciliacion.service';

// FR-15.4 (#74): flujo de conciliar un archivo contra el resumen, con repositorios simulados.
const CSV = Buffer.from('fecha,comercio,monto\n2027-01-05,Super Norte,1000\n');
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');

function armar(
  over: {
    tarjeta?: { tipo: string } | null;
    resumen?: { periodo: string } | null;
    existente?: string | null;
    creada?: boolean;
  } = {},
) {
  const tarjetas = {
    tarjetaDelUsuario: jest
      .fn()
      .mockResolvedValue(
        over.tarjeta === undefined
          ? { tipo: TipoCuenta.TARJETA_CREDITO }
          : over.tarjeta,
      ),
  } as unknown as TarjetaInterfaceRepository;
  const repo = {
    resumenParaConciliar: jest
      .fn()
      .mockResolvedValue(
        over.resumen === undefined ? { periodo: '2027-01-01' } : over.resumen,
      ),
    conciliacionDeResumen: jest.fn().mockResolvedValue(over.existente ?? null),
    lineasDelSistema: jest.fn().mockResolvedValue([
      {
        id: 'mov-1',
        fecha: '2027-01-05',
        comercio: 'Super Norte',
        monto: 1000,
        origen: 'consumo',
      },
    ]),
    crearConciliacion: jest
      .fn()
      .mockResolvedValue({ id: 'con-1', creada: over.creada ?? true }),
  } as unknown as ConciliacionInterfaceRepository;
  const archivos = {
    guardar: jest.fn().mockResolvedValue('/tmp/x'),
    descartar: jest.fn().mockResolvedValue(undefined),
  } as unknown as ArchivoConciliacionService;
  return {
    servicio: new ConciliacionService(tarjetas, repo, archivos),
    repo,
    archivos,
  };
}

const datos = { nombre: 'r.csv', buffer: CSV };

describe('FR-15.4 ConciliacionService', () => {
  it('concilia un CSV sin diferencias y guarda el archivo', async () => {
    const { servicio, repo, archivos } = armar();

    const res = await servicio.conciliar('u', 't', 'r', datos);

    expect(res).toEqual({ id: 'con-1', diferencias: [] });
    expect(archivos.guardar).toHaveBeenCalledTimes(1);
    expect(repo.crearConciliacion).toHaveBeenCalledTimes(1);
  });

  it('tarjeta inexistente responde 404 y no guarda nada', async () => {
    const { servicio, archivos } = armar({ tarjeta: null });

    await expect(servicio.conciliar('u', 't', 'r', datos)).rejects.toThrow(
      NotFoundException,
    );
    expect(archivos.guardar).not.toHaveBeenCalled();
  });

  it('resumen inexistente responde 404', async () => {
    const { servicio } = armar({ resumen: null });

    await expect(servicio.conciliar('u', 't', 'r', datos)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('resumen ya conciliado responde 409 con el id existente', async () => {
    const { servicio, archivos } = armar({ existente: 'con-0' });

    await expect(servicio.conciliar('u', 't', 'r', datos)).rejects.toThrow(
      ConflictException,
    );
    await expect(servicio.conciliar('u', 't', 'r', datos)).rejects.toThrow(
      /con-0/,
    );
    expect(archivos.guardar).not.toHaveBeenCalled();
  });

  it('PDF válido responde 400 formato no soportado y no guarda nada', async () => {
    const { servicio, archivos } = armar();

    await expect(
      servicio.conciliar('u', 't', 'r', { nombre: 'r.pdf', buffer: PDF }),
    ).rejects.toThrow(/formato no soportado/i);
    expect(archivos.guardar).not.toHaveBeenCalled();
  });

  it('si otra conciliación ganó la carrera, descarta el archivo y responde 409', async () => {
    const { servicio, archivos } = armar({ creada: false });

    await expect(servicio.conciliar('u', 't', 'r', datos)).rejects.toThrow(
      ConflictException,
    );
    expect(archivos.descartar).toHaveBeenCalledWith('/tmp/x');
  });

  it('archivo inválido responde 400', async () => {
    const { servicio } = armar();

    await expect(
      servicio.conciliar('u', 't', 'r', {
        nombre: 'r.csv',
        buffer: Buffer.alloc(0),
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
