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
import { RecurrentesService } from '../service/recurrentes.service';
import { CrearRecurrenteDto } from '../dto/create-recurrente.dto';
import { BusquedaRecurrenteDto } from '../dto/busqueda.recurrente.dto';
import { EditarRecurrenteDto } from '../dto/update-recurrente.dto';

@Controller('recurrentes')
@ApiTags('Recurrentes')
@ApiBearerAuth()
@Authorize()
export class RecurrentesController {
  constructor(private readonly recurrentes: RecurrentesService) {}

  @Post()
  @ApiOperation({ summary: 'Crea una plantilla de ingreso o gasto recurrente' })
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: CrearRecurrenteDto,
  ) {
    return this.recurrentes.crear(dto, usuario_id);
  }

  /** Genera a pedido los movimientos pendientes de hoy (idempotente). */
  @Post('generar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Genera los movimientos pendientes de las plantillas del usuario',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  generar(@User() { id: usuario_id }: UsuarioEntity) {
    return this.recurrentes.generar(undefined, usuario_id);
  }

  @Get()
  @ApiOperation({ summary: 'Lista las plantillas del usuario' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'page', type: 'number', required: false })
  @ApiQuery({ name: 'limit', type: 'number', required: false })
  findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaRecurrenteDto,
  ) {
    return this.recurrentes.listar(usuario_id, param);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obtiene una plantilla del usuario' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  findOne(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recurrentes.obtener(id, usuario_id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Edita, pausa o reanuda una plantilla' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  update(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarRecurrenteDto,
  ) {
    return this.recurrentes.actualizar(id, dto, usuario_id);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Borra la plantilla; los movimientos generados se conservan',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.recurrentes.borrar(id, usuario_id);
  }
}
