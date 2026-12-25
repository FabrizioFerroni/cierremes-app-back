import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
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
import { CreateResponseDto } from '@/shared/utils/dtos/swagger/createresponse.dto';
import { PresupuestosService } from '../service/presupuestos.service';
import { CrearPresupuestoDto } from '../dto/create-presupuesto.dto';
import { EditarPresupuestoDto } from '../dto/update-presupuesto.dto';
import { BusquedaPresupuestoDto } from '../dto/busqueda.presupuesto.dto';
import { CopiarPresupuestoDto } from '../dto/copiar-presupuesto.dto';

@Controller('presupuestos')
@ApiTags('Presupuestos')
@ApiBearerAuth()
@Authorize()
export class PresupuestosController {
  constructor(private readonly presupuestos: PresupuestosService) {}

  @Post()
  @ApiOperation({
    summary: 'Crea el presupuesto mensual de una categoría o el global',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: CrearPresupuestoDto,
  ) {
    return this.presupuestos.crear(dto, usuario_id);
  }

  /** Va antes de ':id' para que 'copiar' no se tome como identificador. */
  @Post('copiar')
  @ApiOperation({
    summary: 'Copia los presupuestos del mes anterior al mes indicado',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  copy(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: CopiarPresupuestoDto,
  ) {
    return this.presupuestos.copiar(dto.mes, usuario_id);
  }

  @Get()
  @ApiOperation({ summary: 'Lista los presupuestos del mes con su progreso' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'mes', type: 'string', required: false })
  @ApiQuery({ name: 'page', type: 'number', required: false })
  @ApiQuery({ name: 'limit', type: 'number', required: false })
  findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaPresupuestoDto,
  ) {
    return this.presupuestos.listar(usuario_id, param);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Edita el límite o el umbral de un presupuesto' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  update(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarPresupuestoDto,
  ) {
    return this.presupuestos.actualizar(id, dto, usuario_id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Borra (lógicamente) un presupuesto' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.presupuestos.borrar(id, usuario_id);
  }
}
