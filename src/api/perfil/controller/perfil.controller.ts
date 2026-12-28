import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { User } from '@/auth/decorators/user.decorator';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { PerfilService } from '../service/perfil.service';
import { ConfiguracionInicialDto } from '../dto/configuracion-inicial.dto';
import { EditarPerfilDto } from '../dto/editar-perfil.dto';
import { EliminarCuentaDto } from '../dto/eliminar-cuenta.dto';

@Controller('perfil')
@ApiTags('Perfil')
@ApiBearerAuth()
@Authorize()
export class PerfilController {
  constructor(private readonly perfil: PerfilService) {}

  @Get()
  @ApiOperation({ summary: 'Perfil y preferencias de quien tiene la sesión' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  obtener(@User() { id: usuario_id }: UsuarioEntity) {
    return this.perfil.obtener(usuario_id);
  }

  @Get('configuracion-inicial')
  @ApiOperation({ summary: 'Indica si falta la configuración inicial' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  configuracionInicial(@User() { id: usuario_id }: UsuarioEntity) {
    return this.perfil.configuracionInicial(usuario_id);
  }

  @Post('configuracion-inicial')
  @ApiOperation({
    summary: 'Guarda la primera cuenta, la moneda base y las preferencias',
  })
  @ApiResponse({ status: HttpStatus.CREATED, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  guardarConfiguracionInicial(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: ConfiguracionInicialDto,
  ) {
    return this.perfil.guardarConfiguracionInicial(usuario_id, dto);
  }

  @Put()
  @ApiOperation({ summary: 'Edita el perfil y las preferencias propias' })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  actualizar(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: EditarPerfilDto,
  ) {
    return this.perfil.actualizar(usuario_id, dto);
  }

  @Delete()
  @ApiOperation({
    summary: 'Elimina la cuenta y todos sus datos (escribir ELIMINAR)',
  })
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  eliminar(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() _dto: EliminarCuentaDto,
  ) {
    return this.perfil.eliminar(usuario_id);
  }
}
