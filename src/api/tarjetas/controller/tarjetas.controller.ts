import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  BadRequestException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { User } from '@/auth/decorators/user.decorator';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { CreateResponseDto } from '@/shared/utils/dtos/swagger/createresponse.dto';
import { CalendarioTarjetaDto } from '../dto/calendario-tarjeta.dto';
import { CompraTarjetaDto } from '../dto/compra-tarjeta.dto';
import { CrearResumenTarjetaDto } from '../dto/resumen-tarjeta.dto';
import { PagoTarjetaDto } from '../dto/pago-tarjeta.dto';
import { SuscripcionTarjetaDto } from '../dto/suscripcion-tarjeta.dto';
import { CalendarioTarjetaService } from '../service/calendario-tarjeta.service';
import { CompraTarjetaService } from '../service/compra-tarjeta.service';
import { PagoTarjetaService } from '../service/pago-tarjeta.service';
import { ResumenTarjetaService } from '../service/resumen-tarjeta.service';
import { SuscripcionTarjetaService } from '../service/suscripcion-tarjeta.service';
import { ConciliacionService } from '../conciliacion/service/conciliacion.service';
import { ConciliacionErrorMensaje } from '../conciliacion/messages/conciliacion.messages';
import { LIMITE_TAMANO_ARCHIVO_BYTES } from '../conciliacion/validations/archivo-resumen.validator';
import { PeriodoPipe } from '../validations/periodo.pipe';

@Controller('tarjetas')
@ApiTags('Tarjetas de crédito')
@ApiBearerAuth()
@Authorize()
export class TarjetasController {
  constructor(
    private readonly compraService: CompraTarjetaService,
    private readonly calendarioService: CalendarioTarjetaService,
    private readonly suscripcionService: SuscripcionTarjetaService,
    private readonly pagoService: PagoTarjetaService,
    private readonly resumenService: ResumenTarjetaService,
    private readonly conciliacionService: ConciliacionService,
  ) {}

  // Va antes de las rutas con :tarjetaId para que no se lea como un id.
  @Get('cuotas-por-terminar')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiOperation({ summary: 'Compras en cuotas que están por terminar' })
  async cuotasPorTerminar(@User() { id: usuario_id }: UsuarioEntity) {
    return await this.compraService.cuotasPorTerminar(usuario_id);
  }

  @Post(':tarjetaId/compras')
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Registra una compra en cuotas con tarjeta' })
  async crearCompra(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Body() dto: CompraTarjetaDto,
  ) {
    return await this.compraService.crear(usuario_id, tarjetaId, dto);
  }

  @Get(':tarjetaId/compras')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Lista las compras de la tarjeta con sus cuotas' })
  async listarCompras(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
  ) {
    return await this.compraService.listar(usuario_id, tarjetaId);
  }

  @Post(':tarjetaId/compras/:compraId/anular')
  @HttpCode(HttpStatus.OK)
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Anula una compra sin cuotas pagadas' })
  async anular(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('compraId', ParseUUIDPipe) compraId: string,
  ) {
    return await this.compraService.anular(usuario_id, tarjetaId, compraId);
  }

  @Post(':tarjetaId/suscripciones')
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Registra una suscripción mensual con tarjeta' })
  async crearSuscripcion(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Body() dto: SuscripcionTarjetaDto,
  ) {
    return await this.suscripcionService.crear(usuario_id, tarjetaId, dto);
  }

  @Get(':tarjetaId/suscripciones')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Lista las suscripciones de la tarjeta' })
  async listarSuscripciones(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
  ) {
    return await this.suscripcionService.listar(usuario_id, tarjetaId);
  }

  @Get(':tarjetaId/suscripciones/:suscripcionId/cargos')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Cargos mensuales de una suscripción' })
  async cargosSuscripcion(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('suscripcionId', ParseUUIDPipe) suscripcionId: string,
  ) {
    return await this.suscripcionService.cargos(
      usuario_id,
      tarjetaId,
      suscripcionId,
    );
  }

  @Post(':tarjetaId/resumenes')
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Genera el resumen de un período (AAAA-MM)' })
  async generarResumen(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Body() dto: CrearResumenTarjetaDto,
  ) {
    return await this.resumenService.generar(usuario_id, tarjetaId, dto);
  }

  @Get(':tarjetaId/resumenes')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Lista los resúmenes, el más reciente primero' })
  async listarResumenes(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
  ) {
    return await this.resumenService.listar(usuario_id, tarjetaId);
  }

  @Get(':tarjetaId/resumenes/:resumenId')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Detalle de un resumen de la tarjeta' })
  async obtenerResumen(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('resumenId', ParseUUIDPipe) resumenId: string,
  ) {
    return await this.resumenService.obtener(usuario_id, tarjetaId, resumenId);
  }

  @Post(':tarjetaId/resumenes/:resumenId/conciliacion')
  @UseInterceptors(
    FileInterceptor('archivo', {
      limits: { fileSize: LIMITE_TAMANO_ARCHIVO_BYTES + 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.PAYLOAD_TOO_LARGE, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Concilia el resumen con un archivo (CSV o XLSX)' })
  async conciliarResumen(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('resumenId', ParseUUIDPipe) resumenId: string,
    @UploadedFile() archivo?: { originalname: string; buffer: Buffer },
  ) {
    if (!archivo) {
      throw new BadRequestException(ConciliacionErrorMensaje.FILE_REQUIRED);
    }
    return await this.conciliacionService.conciliar(
      usuario_id,
      tarjetaId,
      resumenId,
      { nombre: archivo.originalname, buffer: archivo.buffer },
    );
  }

  @Post(':tarjetaId/resumenes/:resumenId/pagos')
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Paga total o parcialmente un resumen de tarjeta' })
  async pagarResumen(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('resumenId', ParseUUIDPipe) resumenId: string,
    @Body() dto: PagoTarjetaDto,
  ) {
    return await this.pagoService.pagar(usuario_id, tarjetaId, resumenId, dto);
  }

  @Get(':tarjetaId/calendario')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Calendario de cierres y vencimientos' })
  async calendario(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
  ) {
    return await this.calendarioService.listar(usuario_id, tarjetaId);
  }

  @Put(':tarjetaId/calendario/:periodo')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Define cierre y vencimiento de un mes (AAAA-MM)' })
  async guardarCalendario(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('tarjetaId', ParseUUIDPipe) tarjetaId: string,
    @Param('periodo', PeriodoPipe) periodo: string,
    @Body() dto: CalendarioTarjetaDto,
  ) {
    return await this.calendarioService.guardar(
      usuario_id,
      tarjetaId,
      periodo,
      dto,
    );
  }
}
