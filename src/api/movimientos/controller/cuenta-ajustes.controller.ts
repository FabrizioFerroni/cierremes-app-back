import {
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { User } from '@/auth/decorators/user.decorator';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { AjusteService } from '../service/ajuste.service';

/** Listado de ajustes de una cuenta: sigue el patrón de rutas de cuentas. */
@Controller('cuentas')
@ApiTags('Ajustes de saldo')
@ApiBearerAuth()
@Authorize()
export class CuentaAjustesController {
  constructor(private readonly ajusteService: AjusteService) {}

  @Get(':cuentaId/ajustes')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Lista los ajustes vigentes de una cuenta' })
  async findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('cuentaId', ParseUUIDPipe) cuentaId: string,
  ) {
    return await this.ajusteService.listar(usuario_id, cuentaId);
  }
}
