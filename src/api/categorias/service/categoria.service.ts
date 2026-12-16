import { Tipos } from '@/shared/utils/enums/tipos.enum';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CategoriaInterfaceRepository } from '../repository/categoria.interface.repository';
import { TransformDto } from '@/shared/utils';
import { CategoriaEntity } from '../entity/categoria.entyty';
import { ResponseCategoriaDto } from '../dto/response/response.categoria.dto';
import { UsuarioService } from '@/api/usuario/service/usuario.service';
import { PaginationService } from '@/core/services/pagination.service';
import { BusquedaPaginadaDto } from '@/shared/utils/dtos/busqueda-paginada.dto';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import {
  CategoriaErrorMensaje,
  CategoriaMensaje,
} from '../messages/categoria.message';
import { AgregarCategoriaDto } from '../dto/create.categoria';
import { plainToInstance } from 'class-transformer';
import { EditarCategoriaDto } from '../dto/update.categoria';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';

@Injectable()
export class CategoriaService {
  private readonly logger = new Logger(CategoriaService.name, {
    timestamp: true,
  });

  constructor(
    @Inject(CategoriaInterfaceRepository)
    private readonly categoriaRepository: CategoriaInterfaceRepository,
    @Inject(TransformDto)
    private readonly transform: TransformDto<
      CategoriaEntity,
      ResponseCategoriaDto
    >,
    @Inject(UsuarioService)
    private readonly usuarioServicio: UsuarioService,
    private readonly paginationService: PaginationService,
    private readonly cache: CacheLecturaService,
  ) {}

  async findAll(usuario_id: string, param: BusquedaPaginadaDto) {
    const { page, limit } = param;
    const q = param.q ?? '';

    const take = limit ?? DefaultPageSize.CATEGORY;
    const skip = this.paginationService.calculateOffset(take, page);

    const usuario = await this.usuarioServicio.findOne(usuario_id);

    const listado = await this.cache.leer(
      'categorias',
      usuario_id,
      `lista:${page}:${take}:${q.toLowerCase()}`,
      async () => {
        const [data, count] = await this.categoriaRepository.obtenerTodos(
          usuario,
          skip,
          take,
          q,
        );

        const categorias: CategoriaEntity[] = this.transform.transformDtoArray(
          data,
          ResponseCategoriaDto,
        );

        const meta = this.paginationService.createMetaTotal(take, page, count);

        return { categorias, meta };
      },
    );
    registrarDato('categoria_listada', usuario_id);
    return listado;
  }

  async getById(id: string, usuario_id: string) {
    return this.cache.leer('categorias', usuario_id, `id:${id}`, async () => {
      const categoria = await this.categoriaRepository.obtenerPorIdYUsuarioId(
        id,
        usuario_id,
      );

      if (!categoria) {
        this.logger.warn(CategoriaErrorMensaje.CATEGORY_NOT_FOUND_LOG);
        throw new NotFoundException(CategoriaErrorMensaje.CATEGORY_NOT_FOUND);
      }

      return this.transform.transformDtoObject(categoria, ResponseCategoriaDto);
    });
  }

  async create(dto: AgregarCategoriaDto, usuario_id?: string) {
    const { nombre, descripcion, color, icono, tipo } = dto;

    await this.validateNombreBD(nombre, null, usuario_id, tipo ?? Tipos.EGRESO);

    const newCategory = {
      nombre,
      descripcion,
      color,
      icono,
      tipo,
      usuario: usuario_id,
    };

    const data = plainToInstance(CategoriaEntity, newCategory);

    const accountSaved = await this.categoriaRepository.guardar(data);

    if (!accountSaved) {
      throw new BadRequestException(CategoriaErrorMensaje.CATEGORY_NOT_SAVED);
    }
    await this.cache.invalidar(usuario_id, 'categorias', 'movimientos');
    registrarDato('categoria_creada', usuario_id, accountSaved.id);
    return CategoriaMensaje.CATEGORY_OK;
  }

  async update(id: string, dto: EditarCategoriaDto, usuario_id: string) {
    const { nombre } = dto;

    const categoria = await this.categoriaRepository.obtenerPorIdYUsuarioId(
      id,
      usuario_id,
    );

    if (!categoria)
      throw new NotFoundException(CategoriaErrorMensaje.CATEGORY_NOT_FOUND);

    const tipo = dto.tipo ?? categoria.tipo;

    if (
      tipo !== categoria.tipo &&
      (await this.categoriaRepository.tieneMovimientos(id))
    ) {
      throw new BadRequestException(
        'No se puede cambiar el tipo de una categoría con movimientos',
      );
    }

    await this.validateNombreBD(
      nombre ?? categoria.nombre,
      id,
      usuario_id,
      tipo,
    );

    const categoriaToUpdate: Partial<CategoriaEntity> = {};

    for (const key in dto) {
      if (dto[key] !== undefined && dto[key] !== null) {
        categoriaToUpdate[key] = dto[key];
      }
    }

    // TODO: Ver como editar usuario
    delete categoriaToUpdate['usuario_id'];

    const cuentaUpdated = await this.categoriaRepository.actualizar(
      id,
      categoriaToUpdate as CategoriaEntity,
    );

    if (!cuentaUpdated) {
      return CategoriaErrorMensaje.CATEGORY_NOT_SAVED;
    }
    await this.cache.invalidar(usuario_id, 'categorias', 'movimientos');
    registrarDato('categoria_actualizada', usuario_id, id);
    return CategoriaMensaje.CATEGORY_UPDATED;
  }

  async remove(id: string, usuario_id: string) {
    const categoria = await this.categoriaRepository.existeRegistro(
      id,
      usuario_id,
    );

    if (!categoria)
      throw new NotFoundException(CategoriaErrorMensaje.CATEGORY_NOT_FOUND);

    const deleted = await this.categoriaRepository.borrar(id);

    if (!deleted.affected) {
      throw new BadRequestException(CategoriaErrorMensaje.CATEGORY_NOT_DELETED);
    }
    await this.cache.invalidar(usuario_id, 'categorias', 'movimientos');
    registrarDato('categoria_borrada', usuario_id, id);
    return CategoriaMensaje.CATEGORY_DELETED;
  }

  async recover(id: string, usuario_id: string) {
    const categoria = await this.categoriaRepository.existeRegistro(
      id,
      usuario_id,
      true,
    );

    if (!categoria)
      throw new NotFoundException(CategoriaErrorMensaje.CATEGORY_NOT_FOUND);

    const recover = await this.categoriaRepository.restaurar(id);

    if (!recover.affected) {
      throw new BadRequestException(
        CategoriaErrorMensaje.CATEGORY_NOT_RESTORED,
      );
    }
    await this.cache.invalidar(usuario_id, 'categorias', 'movimientos');
    registrarDato('categoria_restaurada', usuario_id, id);
    return CategoriaMensaje.CATEGORY_RESTORED;
  }

  async validateNombreBD(
    nombre: string,
    id?: string,
    usuario_id?: string,
    tipo?: Tipos,
  ) {
    const usuario = await this.usuarioServicio.findOneNewUser(usuario_id);

    const existInBD = await this.categoriaRepository.categoriaYaExiste(
      nombre,
      id,
      usuario,
      tipo,
    );

    if (existInBD) {
      this.logger.error(CategoriaErrorMensaje.CATEGORY_NOMBRE_EXIST);
      throw new BadRequestException(
        CategoriaErrorMensaje.CATEGORY_NOMBRE_EXIST,
      );
    }
  }
}
