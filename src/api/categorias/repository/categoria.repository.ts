import { MovimientoEntity } from '@/api/movimientos/entity/movimientos.entity';
import { sinMayusculas } from '@/config/database/sin-mayusculas';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { InjectRepository } from '@nestjs/typeorm';
import {
  CategoriaInterfaceRepository,
  ResultadoReasignacion,
} from './categoria.interface.repository';
import { EstadoListadoCategoria } from '../dto/busqueda.categoria';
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
    estado: EstadoListadoCategoria = EstadoListadoCategoria.ACTIVAS,
  ): Promise<[CategoriaEntity[], number]> {
    const consulta = this.repository
      .createQueryBuilder('e')
      .where('e.usuario_id = :usuarioId', { usuarioId: usuario.id });
    if (estado === EstadoListadoCategoria.ACTIVAS) {
      consulta.andWhere('e.archivada_en IS NULL');
    } else if (estado === EstadoListadoCategoria.ARCHIVADAS) {
      consulta.andWhere('e.archivada_en IS NOT NULL');
    }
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

  /** Archiva la categoría y sus subcategorías. */
  async archivar(id: string, usuarioId: string): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      // Espera a un desarchivado en curso: el UPDATE ve lo que dejó.
      await manager.query(
        'SELECT 1 FROM categorias WHERE id = $1 FOR NO KEY UPDATE',
        [id],
      );
      await manager.query(
        `UPDATE categorias SET archivada_en = now(), updated_at = now()
          WHERE (id = $1 OR padre_id = $1) AND usuario_id = $2
            AND deleted_at IS NULL AND archivada_en IS NULL`,
        [id, usuarioId],
      );
    });
  }

  /** Devuelve false si el padre está archivado. */
  async desarchivar(id: string): Promise<boolean> {
    return await this.repository.manager.transaction(async (manager) => {
      // Mismo orden de bloqueo que los triggers de 006: por id.
      const filas: {
        id: string;
        archivada_en: Date | null;
      }[] = await manager.query(
        `SELECT id, archivada_en FROM categorias
          WHERE id = $1
             OR id = (SELECT padre_id FROM categorias WHERE id = $1)
          ORDER BY id FOR NO KEY UPDATE`,
        [id],
      );
      if (filas.some((f) => f.id !== id && f.archivada_en)) return false;
      await manager.update(CategoriaEntity, id, { archivadaEn: null });
      return true;
    });
  }

  async tieneHijas(id: string): Promise<boolean> {
    return await this.repository.exists({ where: { padreId: id } });
  }

  async reasignarYBorrar(
    id: string,
    destinoId: string,
    usuarioId: string,
  ): Promise<ResultadoReasignacion> {
    return await this.repository.manager.transaction(async (manager) => {
      // Mismo orden de bloqueo que los triggers de 006: por id.
      const filas: {
        id: string;
        tipo: string;
        archivada_en: Date | null;
      }[] = await manager.query(
        `SELECT id, tipo, archivada_en FROM categorias
          WHERE id IN ($1, $2) AND usuario_id = $3 AND deleted_at IS NULL
          ORDER BY id FOR NO KEY UPDATE`,
        [id, destinoId, usuarioId],
      );
      const origen = filas.find((f) => f.id === id);
      const destino = filas.find((f) => f.id === destinoId);
      if (!origen) return 'no_encontrada';
      if (!destino) return 'destino_no_encontrado';
      if (destino.tipo !== origen.tipo || destino.archivada_en) {
        return 'destino_invalido';
      }
      if (await manager.exists(CategoriaEntity, { where: { padreId: id } })) {
        return 'con_hijas';
      }
      // Incluye los movimientos borrados: también bloquean el borrado.
      const [, total] = await manager.query(
        `UPDATE movimientos SET categoria_id = $2, updated_at = now()
          WHERE categoria_id = $1 AND usuario_id = $3`,
        [id, destinoId, usuarioId],
      );
      await manager.softDelete(CategoriaEntity, id);
      return total as number;
    });
  }
}
