import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class ListarAjustesDto {
  @ApiProperty({ description: 'Cuenta de la que se listan los ajustes' })
  @IsUUID()
  cuenta_id: string;
}
