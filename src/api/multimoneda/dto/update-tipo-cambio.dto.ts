import { ApiProperty } from '@nestjs/swagger';
import { Validate } from 'class-validator';
import { ValorTipoCambio } from '../validations/tipo-cambio.validators';

export class EditarTipoCambioDto {
  @Validate(ValorTipoCambio)
  @ApiProperty({ example: 1050 })
  valor: number;
}
