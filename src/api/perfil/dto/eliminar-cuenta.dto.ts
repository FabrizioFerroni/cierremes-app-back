import { ApiProperty } from '@nestjs/swagger';
import { Equals } from 'class-validator';
import { PerfilErrorMensaje } from '../messages/perfil.message';
import { SoloCampos } from '../validations/sin-campos-desconocidos.validator';

export const CONFIRMACION_ELIMINAR = 'ELIMINAR';

export class EliminarCuentaDto {
  @Equals(CONFIRMACION_ELIMINAR, { message: PerfilErrorMensaje.CONFIRMACION })
  @ApiProperty({ example: CONFIRMACION_ELIMINAR })
  confirmacion: string;

  @SoloCampos(['confirmacion'])
  readonly _forma?: never;
}
