import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class ReasignarCategoriaDto {
  @IsUUID()
  @ApiProperty()
  destinoId: string;
}
