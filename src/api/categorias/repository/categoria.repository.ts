import { MovimientoEntity } from '@/api/movimientos/entity/movimientos.entity';
import { sinMayusculas } from '@/config/database/sin-mayusculas';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { InjectRepository } from '@nestjs/typeorm';
import { CategoriaInterfaceRepository } from './categoria.interface.repository';
import { CategoriaEntity } from '../entity/categoria.entyty';
import { Logger } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { Not, Repository, UpdateResult } from 'typeorm';
import { patronParcial } from '@/shared/utils/patron-busqueda';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';

export class CategoriaRepository
  extends BaseAbstractRepository<CategoriaEntity>
  implements CategoriaInterfaceRepository
{
  private readonly logger = new Logger(CategoriaRepository.name, {
    timestamp: true,
  });

  constructor(
    @InjectRepository(CategoriaEntity)
    public repository: Repository<CategoriaEntity>,
  ) {
    super(repository);
  }

  async obtenerTodos(
    usuario: UsuarioEntity,
    skip?: number,
    take?: number,
    q?: string,
  ): Promise<[CategoriaEntity[], number]> {
    const consulta = this.repository
      .createQueryBuilder('e')
      .where('e.usuario_id = :usuarioId', { usuarioId: usuario.id });
    if (q) {
      consulta.andWhere(`e.nombre ILIKE :patron ESCAPE '\\'`, {
        patron: patronParcial(q),
      });
    }
    return await consulta
      .orderBy('lower(e.nombre)', 'ASC')
      .addOrderBy('e.id', 'ASC')
      .offset(skip)
      .limit(take)
      .getManyAndCount();
  }

  async obtenerPorId(id: string): Promise<CategoriaEntity> {
    return await this.findOneById(id);
  }

  async obtenerPorIdYUsuarioId(
    id: string,
    usuarioId: string,
  ): Promise<CategoriaEntity> {
    return await this.findByCondition({
      where: { id, usuario: { id: usuarioId } },
    });
  }

  async obtenerPorIdRel(id: string): Promise<CategoriaEntity> {
    const options = {
      where: {
        id: id,
      },
      relations: {
        usuario: true,
      },
    };
    return await this.findByCondition(options);
  }

  async guardar(data: CategoriaEntity): Promise<CategoriaEntity> {
    const create: CategoriaEntity = this.create(data);
    const cuentaSaved: CategoriaEntity = await this.save(create);
    return cuentaSaved;
  }

  async borrar(id: string): Promise<UpdateResult> {
    return await this.softDelete(id);
  }

  async actualizar(id: string, data: CategoriaEntity): Promise<UpdateResult> {
    return await this.update(id, data);
  }

  async obtenerRelaciones(): Promise<CategoriaEntity[]> {
    const options = {
      relations: {},
    };
    return await this.findWithRelations(options);
  }

  async categoriaYaExiste(
    nombre: string,
    id?: string,
    usuario?: UsuarioEntity,
    tipo?: Tipos,
  ): Promise<boolean> {
    if (!nombre) return false;

    const options: any = {
      where: {
        nombre: sinMayusculas(nombre),
        tipo,
        usuario: { id: usuario.id },
      },
      relations: ['usuario'],
    };

    if (id) {
      options.where.id = Not(id);
    }

    const result = await this.findByCondition(options);
    return !!result;
  }

  async tieneMovimientos(id: string): Promise<boolean> {
    return await this.repository.manager.exists(MovimientoEntity, {
      where: { categoria: { id } },
      withDeleted: true,
    });
  }

  async existeRegistro(
    id: string,
    usuarioId: string,
    deleted?: boolean,
  ): Promise<boolean> {
    return await this.exists({
      where: { id, usuario: { id: usuarioId } },
      withDeleted: deleted,
    });
  }

  async restaurar(id: string): Promise<UpdateResult> {
    return await this.restore(id);
  }
}
