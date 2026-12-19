import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Equals } from 'class-validator';

export class BorradoDefinitivoCuentaDto {
  @ApiProperty({
    example: true,
    description: 'Debe ser el booleano true: el borrado no se puede deshacer',
  })
  // El valor tal como llegó: la conversión implícita haría true de "false".
  @Transform(({ obj }) => obj.confirmar)
  @Equals(true, {
    message: 'Para eliminar definitivamente la cuenta enviá "confirmar": true',
  })
  confirmar: boolean;
}
