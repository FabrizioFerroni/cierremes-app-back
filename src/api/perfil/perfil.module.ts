import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransformDto } from '@/shared/utils';
import { UsuarioEntity } from '../usuario/entity/usuario.entity';
import { CuentasModule } from '../cuentas/cuentas.module';
import { PerfilController } from './controller/perfil.controller';
import { PerfilRepository } from './repository/perfil.repository';
import { PerfilInterfaceRepository } from './repository/perfil.interface.repository';
import { PerfilService } from './service/perfil.service';

@Module({
  controllers: [PerfilController],
  imports: [TypeOrmModule.forFeature([UsuarioEntity]), CuentasModule],
  providers: [
    PerfilService,
    TransformDto,
    {
      provide: PerfilInterfaceRepository,
      useClass: PerfilRepository,
    },
  ],
})
export class PerfilModule {}
