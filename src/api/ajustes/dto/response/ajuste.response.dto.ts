import { ApiProperty } from '@nestjs/swagger';
import { DireccionAjuste } from '../../types/ajuste.type';

export class AjusteResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() cuenta_id: string;
  @ApiProperty({ description: 'Usuario que registró el ajuste' })
  usuario_id: string;
  @ApiProperty() importe: number;
  @ApiProperty({ enum: ['aumentar', 'disminuir'] }) direccion: DireccionAjuste;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha: string;
  @ApiProperty() motivo: string;
  @ApiProperty({ nullable: true }) nota: string | null;
}
