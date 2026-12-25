import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { RecurrenteEntity } from '../entity/recurrente.entity';
import {
  ContextoGeneracion,
  RecurrenteInterfaceRepository,
} from '../repository/recurrente.interface.repository';
import { RecurrenteErrorMensaje } from '../messages/recurrente.message';
import { PaginationService } from '@/core/services/pagination.service';
import { TransformDto } from '@/shared/utils';
import { instanceToPlain } from 'class-transformer';
import { ResponseRecurrenteDto } from '../dto/response/response.recurrente.dto';
import { RecurrentesService } from './recurrentes.service';

// El servicio solo tiene lógica de negocio: todo acceso a datos pasa por el repositorio.
const plantilla = (extra: Partial<RecurrenteEntity> = {}): RecurrenteEntity =>
  ({
    id: 'r1',
    usuarioId: 'u1',
    cuentaId: 'c1',
    categoriaId: 'k1',
    tipo: 'Egreso',
    concepto: 'Gimnasio',
    importe: 800,
    frecuencia: 'mensual',
    diaEjecucion: 5,
    fechaInicio: '2027-01-01',
    fechaFin: null,
    estado: 'activa',
    ...extra,
  }) as RecurrenteEntity;

const crearServicio = (
  ultimo: string | null,
  plantillas: RecurrenteEntity[],
) => {
  const ctx = {
    ultimoProceso: jest.fn().mockResolvedValue(ultimo),
    plantillasActivas: jest.fn().mockResolvedValue(plantillas),
    insertarOcurrencias: jest.fn().mockResolvedValue(1),
    avanzarUltimoProceso: jest.fn().mockResolvedValue(undefined),
  } satisfies ContextoGeneracion;
  const repo = {
    enTransaccion: jest.fn((fn: (c: ContextoGeneracion) => Promise<unknown>) =>
      fn(ctx),
    ),
    obtenerPorIdYUsuario: jest.fn(),
    cuentaActivaDelUsuario: jest.fn().mockResolvedValue(true),
    categoriaActivaDelUsuario: jest.fn().mockResolvedValue(true),
  };
  const cache = { invalidar: jest.fn() };
  const servicio = new RecurrentesService(
    repo as unknown as RecurrenteInterfaceRepository,
    cache as unknown as CacheLecturaService,
    new PaginationService(),
    new TransformDto<ResponseRecurrenteDto, ResponseRecurrenteDto>(),
  );
  return { servicio, repo, ctx, cache };
};

describe('RecurrentesService (con repositorio simulado)', () => {
  it('obtener una plantilla ajena o inexistente da 404 con el mensaje común', async () => {
    const { servicio, repo } = crearServicio(null, []);
    repo.obtenerPorIdYUsuario.mockResolvedValue(null);
    const error = await servicio.obtener('x', 'u1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).message).toBe(
      RecurrenteErrorMensaje.NO_ENCONTRADA,
    );
  });

  it('obtener responde un ResponseRecurrenteDto sin datos internos', async () => {
    const { servicio, repo } = crearServicio(null, []);
    repo.obtenerPorIdYUsuario.mockResolvedValue(
      plantilla({ createdAt: new Date(), updatedAt: new Date() }),
    );
    const res = await servicio.obtener('r1', 'u1');
    expect(res).toBeInstanceOf(ResponseRecurrenteDto);
    // Sin depender del interceptor global: el objeto mismo no trae datos internos.
    expect(Object.keys(res).sort()).toEqual(
      [
        'categoriaId',
        'concepto',
        'cuentaId',
        'diaEjecucion',
        'estado',
        'fechaFin',
        'fechaInicio',
        'frecuencia',
        'id',
        'importe',
        'tipo',
      ].sort(),
    );
    expect(instanceToPlain(res)).toEqual({
      id: 'r1',
      concepto: 'Gimnasio',
      tipo: 'Egreso',
      importe: 800,
      categoriaId: 'k1',
      cuentaId: 'c1',
      frecuencia: 'mensual',
      diaEjecucion: 5,
      fechaInicio: '2027-01-01',
      fechaFin: null,
      estado: 'activa',
    });
  });

  it('crear con una cuenta que no es del usuario da 400 sobre cuenta_id', async () => {
    const { servicio, repo } = crearServicio(null, []);
    repo.cuentaActivaDelUsuario.mockResolvedValue(false);
    const error = await servicio
      .crear(
        {
          concepto: 'Gimnasio',
          tipo: 'Egreso',
          importe: 800,
          categoria_id: 'k1',
          cuenta_id: 'c1',
          frecuencia: 'mensual',
          dia_ejecucion: 5,
          fecha_inicio: '2027-01-01',
        } as never,
        'u1',
      )
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).message).toBe(
      RecurrenteErrorMensaje.CUENTA_INVALIDA,
    );
  });

  it('generar global: recorre desde el día siguiente al último proceso y avanza el marcador', async () => {
    const { servicio, ctx, cache } = crearServicio('2027-01-03', [plantilla()]);
    const res = await servicio.generar('2027-01-06');
    expect(ctx.ultimoProceso).toHaveBeenCalledWith(true);
    expect(ctx.plantillasActivas).toHaveBeenCalledWith(
      '2027-01-04',
      '2027-01-06',
      undefined,
    );
    expect(ctx.insertarOcurrencias).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'r1' }),
      ['2027-01-05'],
    );
    expect(ctx.avanzarUltimoProceso).toHaveBeenCalledWith('2027-01-06');
    expect(cache.invalidar).toHaveBeenCalledWith(
      'u1',
      'movimientos',
      'cuentas',
    );
    expect(res).toEqual({ generados: 1 });
  });

  it('generar a pedido de un usuario no bloquea ni avanza el marcador', async () => {
    const { servicio, ctx } = crearServicio('2027-01-03', [plantilla()]);
    await servicio.generar('2027-01-06', 'u1');
    expect(ctx.ultimoProceso).toHaveBeenCalledWith(false);
    expect(ctx.plantillasActivas).toHaveBeenCalledWith(
      '2027-01-04',
      '2027-01-06',
      'u1',
    );
    expect(ctx.avanzarUltimoProceso).not.toHaveBeenCalled();
  });

  it('primera corrida (sin marcador): solo hoy', async () => {
    const { servicio, ctx } = crearServicio(null, []);
    await servicio.generar('2027-01-06');
    expect(ctx.plantillasActivas).toHaveBeenCalledWith(
      '2027-01-06',
      '2027-01-06',
      undefined,
    );
  });
});
