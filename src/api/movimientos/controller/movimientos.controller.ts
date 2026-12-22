import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PaginationDto } from '@/shared/utils/dtos/pagination.dto';
import { MovimientosService } from '../service/movimientos.service';
import { AgregarMovimientoDto } from '../dto/create.dto';
import { ExportarMovimientosDto, TotalMesDto } from '../dto/export.dto';
import { MensualMovimientosDto } from '../dto/mensual.dto';
import { EditarMovimientoDto } from '../dto/update.dto';
import { User } from '@/auth/decorators/user.decorator';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { CreateResponseDto } from '@/shared/utils/dtos/swagger/createresponse.dto';

@Controller('movimientos')
@ApiTags('Movimientos')
@ApiBearerAuth()
@Authorize()
export class MovimientosController {
  constructor(private readonly movimientoService: MovimientosService) {}

  @Get()
  @ApiResponse({
    status: HttpStatus.OK,
    type: OkResponseDto,
    description: 'Metodo para obtener todos los movimientos del usuario',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    isArray: false,
    description: 'Movimiento no encontrado',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @ApiOperation({
    summary: 'Obtiene todos los movimientos del usuario',
  })
  @ApiQuery({ name: 'page', type: 'number', required: false })
  @ApiQuery({ name: 'limit', type: 'number', required: false })
  findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: PaginationDto,
  ) {
    return this.movimientoService.findAll(usuario_id, param);
  }

  @Get('export')
  @ApiOperation({
    summary:
      'Exporta los movimientos del usuario en CSV (desde/hasta opcionales)',
  })
  @ApiResponse({ status: HttpStatus.OK, description: 'Archivo CSV adjunto' })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Fechas inválidas o desde posterior a hasta',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  async exportar(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() { desde, hasta }: ExportarMovimientosDto,
    @Res() res: Response,
  ) {
    const csv = await this.movimientoService.exportarCsv(
      usuario_id,
      desde,
      hasta,
    );
    const rango =
      desde || hasta ? `_${desde ?? 'inicio'}_${hasta ?? 'hoy'}` : '';
    res
      .status(HttpStatus.OK)
      .set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="movimientos${rango}.csv"`,
        'Cache-Control': 'no-store',
      })
      // BOM UTF-8: Excel lo necesita para leer bien los acentos
      .send(`\uFEFF${csv}`);
  }

  @Get('total')
  @ApiOperation({ summary: 'Total de los movimientos pagados de un mes' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'mes ausente o con formato distinto de AAAA-MM',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  async total(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() { mes }: TotalMesDto,
  ) {
    return await this.movimientoService.totalDelMes(usuario_id, mes);
  }

  @Get('mensual')
  @ApiOperation({
    summary:
      'Vista mensual: período, resumen y movimientos, con filtros combinables',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Parámetros inválidos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  async mensual(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: MensualMovimientosDto,
  ) {
    return await this.movimientoService.vistaMensual(usuario_id, param);
  }

  @Get(':id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OkResponseDto,
    description: 'Metodo para obtener un movimiento del usuario por id',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    description: 'Movimiento no encontrado',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @ApiOperation({ summary: 'Buscar un movimietno por el id' })
  async findOne(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.movimientoService.getById(id, usuario_id);
  }

  @Post()
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: CreateResponseDto,
    description: 'Metodo para crear un nuevo movimiento para el usuario',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    description: 'Movimiento no encontrado',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @ApiOperation({ summary: 'Agregar un nuevo movimiento' })
  async create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: AgregarMovimientoDto,
  ) {
    return await this.movimientoService.create(dto, usuario_id);
  }

  @Put(':id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OkResponseDto,
    description: 'Metodo para editar un movimiento del usuario por id',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    description: 'Movimiento no encontrada',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @ApiOperation({ summary: 'Editar un movimiento por su id' })
  async update(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarMovimientoDto,
  ) {
    return await this.movimientoService.update(id, dto, usuario_id);
  }

  @Delete(':id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OkResponseDto,
    description: 'Metodo para eliminar un movimiento del usuario por id',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    description: 'Movimiento no encontrada',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @ApiOperation({ summary: 'Elimina un movimiento por el id' })
  async remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.movimientoService.remove(id, usuario_id);
  }

  @Post(':id')
  @ApiResponse({
    status: HttpStatus.OK,
    type: OkResponseDto,
    description: 'Metodo para restaurar un movimiento del usuario por id',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    type: ErrorResponseDto,
    description: 'Datos incorrectos',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    type: ErrorResponseDto,
    description: 'No autorizado',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    type: ErrorResponseDto,
    description: 'Movimiento no encontrada',
  })
  @ApiResponse({
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    type: ErrorResponseDto,
    description: 'Hubo un error interno en el servidor',
  })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restaura un movimiento por el id' })
  async recover(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.movimientoService.recover(id, usuario_id);
  }
}
