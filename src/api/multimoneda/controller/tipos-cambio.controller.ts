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
import { MultimonedaService } from '../service/multimoneda.service';
import { CreateTipoCambioDto } from '../dto/create-tipo-cambio.dto';
import { EditarTipoCambioDto } from '../dto/update-tipo-cambio.dto';
import { BusquedaTipoCambioDto } from '../dto/busqueda-tipo-cambio.dto';

@Controller('tipos-cambio')
@ApiTags('Multimoneda')
@ApiBearerAuth()
@Authorize()
export class TiposCambioController {
  constructor(private readonly multimoneda: MultimonedaService) {}

  @Post()
  @ApiOperation({
    summary: 'Carga el tipo de cambio de un día (si existe, lo corrige)',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: CreateTipoCambioDto,
  ) {
    return this.multimoneda.guardarTipoCambio(dto, usuario_id);
  }

  @Get()
  @ApiOperation({ summary: 'Lista la tabla de tipos de cambio del usuario' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiQuery({ name: 'moneda_origen', type: 'string', required: false })
  @ApiQuery({ name: 'moneda_destino', type: 'string', required: false })
  @ApiQuery({ name: 'page', type: 'number', required: false })
  @ApiQuery({ name: 'limit', type: 'number', required: false })
  findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() param: BusquedaTipoCambioDto,
  ) {
    return this.multimoneda.listarTiposCambio(usuario_id, param);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Corrige el valor de un tipo de cambio' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  update(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarTipoCambioDto,
  ) {
    return this.multimoneda.actualizarTipoCambio(id, dto, usuario_id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Elimina un tipo de cambio de la tabla' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.multimoneda.eliminarTipoCambio(id, usuario_id);
  }
}
