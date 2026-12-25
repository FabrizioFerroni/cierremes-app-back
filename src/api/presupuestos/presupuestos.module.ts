import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransformDto } from '@/shared/utils';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { PresupuestoEntity } from './entity/presupuesto.entity';
import { PresupuestosController } from './controller/presupuestos.controller';
import { PresupuestoRepository } from './repository/presupuesto.repository';
import { PresupuestoInterfaceRepository } from './repository/presupuesto.interface.repository';
import { PresupuestosService } from './service/presupuestos.service';

@Module({
  controllers: [PresupuestosController],
  imports: [
    TypeOrmModule.forFeature([PresupuestoEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    PresupuestosService,
    TransformDto,
    {
      provide: PresupuestoInterfaceRepository,
      useClass: PresupuestoRepository,
    },
  ],
  exports: [PresupuestosService],
})
export class PresupuestosModule {}
