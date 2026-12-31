import { ApiProperty } from '@nestjs/swagger';

export class CategoriaCuotaResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() nombre: string;
}

export class MovimientoCuotaResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() importe: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha: string;
  @ApiProperty() estado: number;
}

export class TarjetaResumenResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() nombre: string;
  @ApiProperty() moneda: string;
  @ApiProperty() tipo: string;
}

export class CuotaResponseDto {
  @ApiProperty() numero: number;
  @ApiProperty() importe: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_vencimiento: string;
  @ApiProperty({ enum: ['pendiente', 'pagada', 'anulada'] }) estado: string;
  @ApiProperty({ type: CategoriaCuotaResponseDto })
  categoria: CategoriaCuotaResponseDto;
  @ApiProperty({ type: MovimientoCuotaResponseDto })
  movimiento: MovimientoCuotaResponseDto;
}

export class CompraResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() comercio: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha: string;
  @ApiProperty({ type: CategoriaCuotaResponseDto })
  categoria: CategoriaCuotaResponseDto;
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
  @ApiProperty({ type: TarjetaResumenResponseDto })
  tarjeta: TarjetaResumenResponseDto;
  @ApiProperty() comercio: string;
  @ApiProperty() moneda: string;
  @ApiProperty() total: number;
  @ApiProperty() cuotas_restantes: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_ultima_cuota: string;
}

export class SuscripcionResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() concepto: string;
  @ApiProperty({ type: CategoriaCuotaResponseDto })
  categoria: CategoriaCuotaResponseDto;
  @ApiProperty() moneda: string;
  @ApiProperty() importe: number;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_inicio: string;
  @ApiProperty({ enum: ['activa', 'pausada', 'cancelada'] }) estado: string;
}

export class CargoSuscripcionResponseDto {
  @ApiProperty({ description: 'AAAA-MM-DD (primer día del período)' })
  periodo: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_vencimiento: string;
  @ApiProperty() moneda: string;
  @ApiProperty() importe: number;
  @ApiProperty({ type: MovimientoCuotaResponseDto })
  movimiento: MovimientoCuotaResponseDto;
}

export class ResumenResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'AAAA-MM' }) periodo: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_cierre: string;
  @ApiProperty({ description: 'AAAA-MM-DD' }) fecha_vencimiento: string;
  @ApiProperty() saldo_anterior: number;
  @ApiProperty() consumos_ars: number;
  @ApiProperty() cuotas_ars: number;
  @ApiProperty() suscripciones_ars: number;
  @ApiProperty() pagos_ars: number;
  @ApiProperty() saldo_cierre_ars: number;
  @ApiProperty({ description: 'Saldo en USD; 0 si no hay deuda en USD' })
  saldo_cierre_usd: number;
  @ApiProperty({ enum: ['abierto', 'cerrado', 'parcial', 'pagado'] })
  estado: string;
}
