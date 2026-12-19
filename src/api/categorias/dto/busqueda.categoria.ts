import { BusquedaPaginadaDto } from '@/shared/utils/dtos/busqueda-paginada.dto';
import { IsEnum, IsOptional } from 'class-validator';

export enum EstadoListadoCategoria {
  ACTIVAS = 'activas',
  ARCHIVADAS = 'archivadas',
  TODAS = 'todas',
}

/** Por defecto solo las activas: son las que ofrecen los selectores. */
export class BusquedaCategoriaDto extends BusquedaPaginadaDto {
  @IsOptional()
  @IsEnum(EstadoListadoCategoria, {
    message: 'estado debe ser activas, archivadas o todas',
  })
  readonly estado?: EstadoListadoCategoria = EstadoListadoCategoria.ACTIVAS;
}
