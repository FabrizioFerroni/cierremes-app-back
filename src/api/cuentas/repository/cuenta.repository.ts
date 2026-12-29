import { sinMayusculas } from '@/config/database/sin-mayusculas';
import { InjectRepository } from '@nestjs/typeorm';
import { CuentaEntity } from '../entity/cuenta.entity';
import {
  CuentaInterfaceRepository,
  ResultadoBorradoDefinitivo,
} from './cuenta.interface.repository';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { Not, Repository, UpdateResult } from 'typeorm';
import { patronParcial } from '@/shared/utils/patron-busqueda';
import { TransformDto } from '@/shared/utils';
import { Inject, Logger } from '@nestjs/common';
import { ResponseCuentaDto } from '../dto/response/response.cuenta.dto';
import { EstadoListadoCuenta } from '../utils/cuentas.enum';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';

export class CuentaRepository
  extends BaseAbstractRepository<CuentaEntity>
  implements CuentaInterfaceRepository
{
  private readonly logger = new Logger(CuentaRepository.name, {
    timestamp: true,
  });

  constructor(
    @InjectRepository(CuentaEntity)
    public repository: Repository<CuentaEntity>,
    @Inject(TransformDto)
    private readonly transform: TransformDto<CuentaEntity, ResponseCuentaDto>,
  ) {
    super(repository);
  }

  async obtenerTodos(skip?: number, take?: number): Promise<CuentaEntity[]> {
    const options = {
      skip: skip,
      take: take,
      relations: {
        usuario: true,
      },
    };

    return await this.findAll(options);
  }

  async obtenerTodosAndCount(
    skip?: number,
    take?: number,
  ): Promise<[CuentaEntity[], number]> {
    const options = {
      skip: skip,
      take: take,
      relations: {
        usuario: true,
      },
    };

    return await this.findAndCount(options);
  }

  async obtenerTodosPorUsuario(
    usuario: UsuarioEntity,
    skip?: number,
    take?: number,
    q?: string,
    estado: EstadoListadoCuenta = EstadoListadoCuenta.ACTIVAS,
  ): Promise<[CuentaEntity[], number]> {
    const consulta = this.repository
      .createQueryBuilder('e')
      .where('e.usuario_id = :usuarioId', { usuarioId: usuario.id });
    if (estado === EstadoListadoCuenta.ACTIVAS) {
      consulta.andWhere('e.archivada_en IS NULL');
    } else if (estado === EstadoListadoCuenta.ARCHIVADAS) {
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

  async obtenerPorId(id: string): Promise<CuentaEntity> {
    return await this.findOneById(id);
  }

  async obtenerPorIdYUsuarioId(
    id: string,
    usuario: UsuarioEntity,
  ): Promise<CuentaEntity> {
    const options = {
      where: {
        id: String(id),
        usuario: { id: usuario.id },
      },
    };

    const cuenta = await this.findByCondition(options);

    if (!cuenta) {
      return null;
    }

    return cuenta;
  }

  async obtenerPorIdRel(id: string): Promise<CuentaEntity> {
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

  async guardar(data: CuentaEntity): Promise<CuentaEntity> {
    const create: CuentaEntity = this.create(data);
    const cuentaSaved: CuentaEntity = await this.save(create);
    return cuentaSaved;
  }

  async borrar(id: string): Promise<UpdateResult> {
    return await this.softDelete(id);
  }

  async actualizar(id: string, data: CuentaEntity): Promise<UpdateResult> {
    return await this.update(id, data);
  }

  async obtenerRelaciones(): Promise<CuentaEntity[]> {
    const options = {
      relations: {},
    };
    return await this.findWithRelations(options);
  }

  async cuentaYaExiste(
    nombre: string,
    id?: string,
    usuario?: UsuarioEntity,
  ): Promise<boolean> {
    const options: any = {
      where: {
        nombre: sinMayusculas(nombre),
        usuario: { id: usuario.id },
      },
      relations: ['usuario'],
    };

    if (id) {
      options.where.id = Not(id);
    }

    if (!nombre) return false;

    const result = await this.findByCondition(options);
    return !!result;
  }

  async nroCuentaYaExiste(
    nroCuenta: string,
    id?: string,
    usuario?: UsuarioEntity,
  ): Promise<boolean> {
    let result: CuentaEntity;

    if (!id) {
      const options = {
        where: {
          nroCuenta: String(nroCuenta),
          usuario: {
            id: usuario.id,
          },
        },
        relations: ['usuario'],
      };

      result = await this.findByCondition(options);
    } else {
      const options = {
        where: {
          nroCuenta: String(nroCuenta),
          id: Not(id),
        },
      };

      result = await this.findByCondition(options);
    }

    return !!result;
  }

  async archivar(id: string, archivar: boolean): Promise<UpdateResult> {
    return await this.repository
      .createQueryBuilder()
      .update(CuentaEntity)
      .set({ archivadaEn: archivar ? () => 'now()' : null })
      .where('id = :id', { id })
      .execute();
  }

  async tieneMovimientos(id: string): Promise<boolean> {
    // Los ajustes de saldo (FR-16) también cuentan como historial de la cuenta.
    const filas = await this.repository.query(
      `
       SELECT
	        1
       FROM movimientos AS MO
       WHERE MO.cuenta_id = $1::UUID
       UNION ALL
       SELECT
	        1
       FROM ajustes_saldo AS AJ
       WHERE AJ.cuenta_id = $1::UUID
       LIMIT 1
      `,
      [id],
    );
    return filas.length > 0;
  }

  async borrarDefinitivo(
    id: string,
    usuarioId: string,
  ): Promise<ResultadoBorradoDefinitivo> {
    return await this.repository.manager.transaction(async (tx) => {
      // Primero los movimientos y después la cuenta: el mismo orden de bloqueo
      // que al editar un movimiento, para no cruzarse (interbloqueo).
      await tx.query(
        'SELECT 1 FROM movimientos WHERE cuenta_id = $1 AND usuario_id = $2 FOR UPDATE',
        [id, usuarioId],
      );
      const [cuenta] = await tx.query(
        `SELECT archivada_en FROM cuentas
          WHERE id = $1 AND usuario_id = $2 AND deleted_at IS NULL
          FOR UPDATE`,
        [id, usuarioId],
      );
      if (!cuenta) return { estado: 'no_encontrada' };
      if (!cuenta.archivada_en) return { estado: 'activa' };

      // DELETE físico: los triggers de 005 solo miran altas, cambios de cuenta
      // y borrado lógico, así que no intervienen.
      const [{ total }] = await tx.query(
        `WITH borrados AS (DELETE FROM movimientos WHERE cuenta_id = $1 RETURNING 1)
         SELECT count(*)::int AS total FROM borrados`,
        [id],
      );
      // Los ajustes de saldo (FR-16) tienen FK a la cuenta: se borran antes.
      await tx.query('DELETE FROM ajustes_saldo WHERE cuenta_id = $1', [id]);
      await tx.query('DELETE FROM cuentas WHERE id = $1', [id]);
      return { estado: 'borrada', movimientos: total };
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
