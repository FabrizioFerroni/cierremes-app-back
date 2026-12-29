import { ApiProperty } from '@nestjs/swagger';

export class CuotaResponseDto {
  @ApiProperty() numero: number;
  @ApiProperty() importe: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_vencimiento: string;
  @ApiProperty({ enum: ['pendiente', 'pagada', 'anulada'] }) estado: string;
  @ApiProperty() movimiento_id: string;
}

export class CompraResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() comercio: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha: string;
  @ApiProperty() categoria_id: string;
  @ApiProperty() moneda: string;
  @ApiProperty() total: number;
  @ApiProperty() cantidad_cuotas: number;
  @ApiProperty({ enum: ['activa', 'anulada'] }) estado: string;
  @ApiProperty({ type: [CuotaResponseDto] }) cuotas: CuotaResponseDto[];
}

export class CalendarioResponseDto {
  @ApiProperty({ description: 'AAAA-MM' }) periodo: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_cierre: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_vencimiento: string;
}

export class CuotasPorTerminarResponseDto {
  @ApiProperty() compra_id: string;
  @ApiProperty() tarjeta_id: string;
  @ApiProperty() comercio: string;
  @ApiProperty() moneda: string;
  @ApiProperty() total: number;
  @ApiProperty() cuotas_restantes: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_ultima_cuota: string;
}
