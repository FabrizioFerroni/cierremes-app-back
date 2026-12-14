import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { AuthInterfaceRepository } from './auth.interface.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

export class AuthRepository
  extends BaseAbstractRepository<UsuarioEntity>
  implements AuthInterfaceRepository
{
  constructor(
    @InjectRepository(UsuarioEntity)
    public repository: Repository<UsuarioEntity>,
  ) {
    super(repository);
  }

  async obtenerPorEmail(email: string): Promise<UsuarioEntity> {
    const user = await this.repository
      .createQueryBuilder('u')
      .addSelect('u.password')
      .where('lower(u.email) = lower(:email)', { email: String(email) })
      .getOne();

    return user ?? null;
  }
}
