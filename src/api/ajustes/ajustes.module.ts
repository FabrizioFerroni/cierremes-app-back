import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { AjustesController } from './controller/ajustes.controller';
import { AjusteEntity } from './entity/ajuste.entity';
import { AjusteInterfaceRepository } from './repository/ajuste.interface.repository';
import { AjusteRepository } from './repository/ajuste.repository';
import { AjusteService } from './service/ajuste.service';

@Module({
  controllers: [AjustesController],
  imports: [
    TypeOrmModule.forFeature([AjusteEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    AjusteService,
    {
      provide: AjusteInterfaceRepository,
      useClass: AjusteRepository,
    },
  ],
})
export class AjustesModule {}
