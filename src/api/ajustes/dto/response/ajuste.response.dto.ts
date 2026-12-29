import { ApiProperty } from '@nestjs/swagger';
import { DireccionAjuste } from '../../types/ajuste.type';

export class AjusteUsuarioResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() nombre: string;
  @ApiProperty() apellido: string;
  @ApiProperty() email: string;
}

export class AjusteCuentaResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() nombre: string;
  @ApiProperty() moneda: string;
  @ApiProperty() tipo: string;
}

export class AjusteResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: AjusteUsuarioResponseDto })
  usuario: AjusteUsuarioResponseDto;
  @ApiProperty({ type: AjusteCuentaResponseDto })
  cuenta: AjusteCuentaResponseDto;
  @ApiProperty() importe: number;
  @ApiProperty({ enum: ['aumentar', 'disminuir'] }) direccion: DireccionAjuste;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha: string;
  @ApiProperty() motivo: string;
  @ApiProperty({ nullable: true }) nota: string | null;
}
