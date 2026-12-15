import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  Put,
  ForbiddenException,
  NotFoundException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { UsuarioService } from '../service/usuario.service';
import {
  ApiBearerAuth,
  ApiExcludeController,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { EditarUsuarioDto } from '../dto/update.user';
import { Authorize } from '@/auth/decorators/authorized.decorator';

import { User } from '@/auth/decorators/user.decorator';
import { UsuarioEntity } from '../entity/usuario.entity';
import { Cifrado } from '@/shared/cifrado/cifrado.decorator';

@Controller('usuarios')
@ApiExcludeController()
@ApiTags('Usuarios')
@ApiBearerAuth()
@Authorize()
export class UsuarioController {
  constructor(private readonly usuarioService: UsuarioService) {}

  // Todavía no hay roles: cada usuario solo accede a su propio registro.
  // El listado y el alta quedan cerrados hasta el panel de administración.
  @Get()
  @ApiOperation({ summary: 'Obtiene todos los usuarios' })
  findAll() {
    throw new ForbiddenException();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Buscar un usuario por el id' })
  async findOne(@User() me: UsuarioEntity, @Param('id') id: string) {
    this.soloPropio(me, id);
    return await this.usuarioService.findOne(id);
  }

  @Post()
  @ApiOperation({ summary: 'Agregar un nuevo usuario' })
  create() {
    throw new ForbiddenException();
  }

  @Put(':id')
  @Cifrado()
  @ApiOperation({ summary: 'Editar un usuario por su id' })
  async update(
    @User() me: UsuarioEntity,
    @Param('id') id: string,
    @Body() data: EditarUsuarioDto,
  ) {
    this.soloPropio(me, id);
    return this.usuarioService.update(id, data);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Borrar un usuario por su id' })
  async delete(@User() me: UsuarioEntity, @Param('id') id: string) {
    this.soloPropio(me, id);
    return this.usuarioService.remove(id);
  }

  @Post(':id')
  @ApiOperation({ summary: 'Recuperar un usuario por su id' })
  @HttpCode(HttpStatus.OK)
  async recover(@User() me: UsuarioEntity, @Param('id') id: string) {
    this.soloPropio(me, id);
    return this.usuarioService.recover(id);
  }

  private soloPropio(me: UsuarioEntity, id: string) {
    if (me.id !== id) throw new NotFoundException('Usuario no encontrado');
  }
}
