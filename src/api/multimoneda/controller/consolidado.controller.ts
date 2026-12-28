import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { User } from '@/auth/decorators/user.decorator';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { MultimonedaService } from '../service/multimoneda.service';
import { BusquedaConsolidadoDto } from '../dto/busqueda-consolidado.dto';

@Controller('consolidado')
@ApiTags('Multimoneda')
@ApiBearerAuth()
@Authorize()
export class ConsolidadoController {
  constructor(private readonly multimoneda: MultimonedaService) {}

  @Get()
  @ApiOperation({ summary: 'Totales del mes en la moneda base del usuario' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'mes', type: 'string', required: false })
  totales(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaConsolidadoDto,
  ) {
    return this.multimoneda.consolidado(usuario_id, param);
  }

  @Get('movimientos')
  @ApiOperation({ summary: 'Detalle del mes con tipo de cambio aplicado' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'mes', type: 'string', required: false })
  movimientos(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaConsolidadoDto,
  ) {
    return this.multimoneda.movimientosConsolidados(usuario_id, param);
  }

  @Get('transferencias')
  @ApiOperation({
    summary: 'Transferencias entre monedas con su diferencia de cambio',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'mes', type: 'string', required: false })
  transferencias(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaConsolidadoDto,
  ) {
    return this.multimoneda.transferenciasConsolidadas(usuario_id, param);
  }
}
