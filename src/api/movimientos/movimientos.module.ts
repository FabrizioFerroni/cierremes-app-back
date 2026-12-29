import { CoreModule } from '@/core/core.module';
import { Module } from '@nestjs/common';
import { UsuarioModule } from '../usuario/usuario.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MovimientoEntity } from './entity/movimientos.entity';
import { TransformDto } from '@/shared/utils';
import { MovimientoInterfaceRepository } from './repository/movimiento.interface.repository';
import { MovimientoRepository } from './repository/movimiento.repository';
import { MovimientosService } from './service/movimientos.service';
import { MovimientosController } from './controller/movimientos.controller';
import { TransferenciasController } from './controller/transferencias.controller';
import { TransferenciasService } from './service/transferencias.service';

import { UnidadDeTrabajoMovimientos } from './repository/movimientos.unit-of-work';
import { TypeOrmUnidadDeTrabajoMovimientos } from './repository/typeorm-movimientos.unit-of-work';

@Module({
  controllers: [MovimientosController, TransferenciasController],
  imports: [
    TypeOrmModule.forFeature([MovimientoEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    MovimientosService,
    TransferenciasService,
    {
      provide: MovimientoInterfaceRepository,
      useClass: MovimientoRepository,
    },
    {
      provide: UnidadDeTrabajoMovimientos,
      useClass: TypeOrmUnidadDeTrabajoMovimientos,
    },
    TransformDto,
  ],
  exports: [MovimientosService],
})
export class MovimientosModule {}
