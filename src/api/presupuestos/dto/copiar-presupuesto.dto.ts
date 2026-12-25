import { ApiProperty } from '@nestjs/swagger';
import { Validate } from 'class-validator';
import { MesPresupuesto } from '../validations/mes.validators';

export class CopiarPresupuestoDto {
  /** Mes destino (AAAA-MM-01): se copian los presupuestos del mes anterior. */
  @Validate(MesPresupuesto)
  @ApiProperty({ example: '2026-07-01' })
  mes: string;
}
