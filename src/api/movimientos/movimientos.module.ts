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

import { AjusteEntity } from './entity/ajuste.entity';
import { AjusteInterfaceRepository } from './repository/ajuste.interface.repository';
import { AjusteRepository } from './repository/ajuste.repository';
import { AjusteService } from './service/ajuste.service';
import { AjustesController } from './controller/ajustes.controller';
import { CuentaAjustesController } from './controller/cuenta-ajustes.controller';
import { UnidadDeTrabajoMovimientos } from './repository/movimientos.unit-of-work';
import { TypeOrmUnidadDeTrabajoMovimientos } from './repository/typeorm-movimientos.unit-of-work';

@Module({
  controllers: [
    MovimientosController,
    TransferenciasController,
    AjustesController,
    CuentaAjustesController,
  ],
  imports: [
    TypeOrmModule.forFeature([MovimientoEntity, AjusteEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    MovimientosService,
    TransferenciasService,
    AjusteService,
    {
      provide: AjusteInterfaceRepository,
      useClass: AjusteRepository,
    },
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
