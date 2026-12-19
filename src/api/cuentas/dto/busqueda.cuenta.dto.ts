import { BusquedaPaginadaDto } from '@/shared/utils/dtos/busqueda-paginada.dto';
import { IsEnum, IsOptional } from 'class-validator';
import { EstadoListadoCuenta } from '../utils/cuentas.enum';

/** Búsqueda de cuentas: por defecto solo las activas (selectores de nuevos movimientos). */
export class BusquedaCuentaDto extends BusquedaPaginadaDto {
  @IsOptional()
  @IsEnum(EstadoListadoCuenta, {
    message: 'estado debe ser activas, archivadas o todas',
  })
  readonly estado?: EstadoListadoCuenta = EstadoListadoCuenta.ACTIVAS;
}
