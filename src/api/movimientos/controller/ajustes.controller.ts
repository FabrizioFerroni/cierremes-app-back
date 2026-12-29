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
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { User } from '@/auth/decorators/user.decorator';
import { Authorize } from '@/auth/decorators/authorized.decorator';
import { ErrorResponseDto } from '@/shared/utils/dtos/swagger/errorresponse.dto';
import { OkResponseDto } from '@/shared/utils/dtos/swagger/okresponse.dto';
import { CreateResponseDto } from '@/shared/utils/dtos/swagger/createresponse.dto';
import { AjusteDto } from '../dto/ajuste.dto';
import { ListarAjustesDto } from '../dto/listar-ajustes.dto';
import { EditarAjusteDto } from '../dto/editar-ajuste.dto';
import { AjusteService } from '../service/ajuste.service';

@Controller('ajustes')
@ApiTags('Ajustes de saldo')
@ApiBearerAuth()
@Authorize()
export class AjustesController {
  constructor(private readonly ajusteService: AjusteService) {}

  @Post()
  @ApiResponse({ status: HttpStatus.CREATED, type: CreateResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Crea un ajuste de saldo en una cuenta (FR-16)' })
  async create(
    @User() { id: usuario_id }: UsuarioEntity,
    @Body() dto: AjusteDto,
  ) {
    return await this.ajusteService.create(usuario_id, dto);
  }

  @Get()
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Lista los ajustes vigentes de una cuenta' })
  async findAll(
    @User() { id: usuario_id }: UsuarioEntity,
    @Query() { cuenta_id }: ListarAjustesDto,
  ) {
    return await this.ajusteService.listar(usuario_id, cuenta_id);
  }

  @Put(':id')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, type: ErrorResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Edita un ajuste de saldo por su id' })
  async update(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarAjusteDto,
  ) {
    return await this.ajusteService.update(id, usuario_id, dto);
  }

  @Delete(':id')
  @ApiResponse({ status: HttpStatus.OK, type: OkResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  @ApiOperation({ summary: 'Elimina un ajuste de saldo por su id' })
  async remove(
    @User() { id: usuario_id }: UsuarioEntity,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.ajusteService.remove(id, usuario_id);
  }
}
