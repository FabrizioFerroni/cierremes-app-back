/* eslint-disable @typescript-eslint/no-unused-vars */

import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository, UpdateResult } from 'typeorm';
import { UsuarioEntity } from '../entity/usuario.entity';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UsuarioInterfaceRepository } from './usuario.interface.repository';
import { plainToInstance } from 'class-transformer';
import { BadRequestException, Inject } from '@nestjs/common';
import { TransformDto } from '@/shared/utils';
import { ResponseUsuarioDto } from '../dto/response/response.user.dto';

export class UsuarioRepository
  extends BaseAbstractRepository<UsuarioEntity>
  implements UsuarioInterfaceRepository
{
  constructor(
    @InjectRepository(UsuarioEntity)
    public repository: Repository<UsuarioEntity>,
    @Inject(TransformDto)
    private readonly transform: TransformDto<UsuarioEntity, ResponseUsuarioDto>,
  ) {
    super(repository);
  }

  async guardar(data: UsuarioEntity): Promise<UsuarioEntity> {
    const create: UsuarioEntity = this.create(data);
    // Usuario y categorías por defecto (FR-02) entran juntos o no entran.
    const userSaved: UsuarioEntity = await this.repository.manager.transaction(
      async (manager) => {
        const saved = await manager.save(create);
        await manager.query('SELECT crear_categorias_por_defecto($1)', [
          saved.id,
        ]);
        return saved;
      },
    );

    if (!userSaved)
      throw new BadRequestException('No se pudo crear el usuario');

    return userSaved;
  }

  async obtenerTodos(
    deletedAt: boolean,
    skip?: number,
    take?: number,
  ): Promise<UsuarioEntity[]> {
    const options = {
      withDeleted: deletedAt,
      skip: skip || 0,
      take: take || 0,
      relations: {
        cuentas: true,
      },
    };

    //TODO: Ver porque el withDeleted no funciona en esta funcion.

    return await this.findAll(options);
  }

  async obtenerPorId(id: string): Promise<UsuarioEntity> {
    return await this.findOneById(id);
  }

  async borrar(id: string): Promise<UpdateResult> {
    return await this.softDelete(id);
  }

  async actualizar(id: string, data: UsuarioEntity): Promise<UpdateResult> {
    return await this.update(id, data);
  }

  async obtenerRelaciones(): Promise<UsuarioEntity[]> {
    const options = {
      relations: {},
    };
    return await this.findWithRelations(options);
  }

  async incrementarIntentos(id: string): Promise<number> {
    const [filas]: [{ intentos: number }[], number] =
      await this.repository.query(
        `
       UPDATE usuarios AS US
       SET
	        intentos_fallidos = CASE
	          WHEN US.bloqueado_hasta IS NOT NULL AND US.bloqueado_hasta <= NOW() THEN 1
	          ELSE US.intentos_fallidos + 1
	        END,
	        bloqueado_hasta = CASE
	          WHEN US.bloqueado_hasta <= NOW() THEN NULL
	          ELSE US.bloqueado_hasta
	        END
       WHERE US.id = $1::UUID
       RETURNING US.intentos_fallidos AS intentos
      `,
        [id],
      );
    return filas[0]?.intentos ?? 0;
  }

  async usuarioYaExiste(email: string, id?: string): Promise<boolean> {
    const query = this.repository
      .createQueryBuilder('u')
      .where('lower(u.email) = lower(:email)', { email: String(email) });

    if (id) query.andWhere('u.id != :id', { id });

    return await query.getExists();
  }

  async obtenerPassword(id: string): Promise<string> {
    const user = await this.repository.findOne({
      where: { id },
      select: { id: true, password: true },
    });
    return user?.password;
  }

  async existeReg(id: string, deleted?: boolean) {
    const options = {
      where: {
        id: id,
      },
      withDeleted: deleted,
    };

    return await this.exists(options);
  }

  async restaurar(id: string) {
    return await this.restore(id);
  }
}
