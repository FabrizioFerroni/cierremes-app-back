import {
  Body,
  Controller,
  Delete,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CreateResponseDto } from '@/shared/utils/dtos/swagger/createresponse.dto';
import { AgregarTransferenciaDto } from '../dto/transferencia.dto';
import { TransferenciasService } from '../service/transferencias.service';

@Controller('transferencias')
@ApiTags('Transferencias')
@ApiBearerAuth()
@Authorize()
export class TransferenciasController {
  constructor(private readonly transferencias: TransferenciasService) {}

  @Post()
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({
    summary: 'Crea una transferencia interna entre dos cuentas propias',
  })
  create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: AgregarTransferenciaDto,
  ) {
    return this.transferencias.crear(dto, usuario_id);
  }

  @Delete(':id')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.UNAUTHORIZED, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Borra las dos patas de una transferencia interna' })
  remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transferencias.borrar(id, usuario_id);
  }
}
