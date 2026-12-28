import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransformDto } from '@/shared/utils';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { TipoCambioEntity } from './entity/tipo-cambio.entity';
import { TiposCambioController } from './controller/tipos-cambio.controller';
import { ConsolidadoController } from './controller/consolidado.controller';
import { MonedaBaseController } from './controller/moneda-base.controller';
import { MultimonedaRepository } from './repository/multimoneda.repository';
import { MultimonedaInterfaceRepository } from './repository/multimoneda.interface.repository';
import { MultimonedaService } from './service/multimoneda.service';

@Module({
  controllers: [
    TiposCambioController,
    ConsolidadoController,
    MonedaBaseController,
  ],
  imports: [
    TypeOrmModule.forFeature([TipoCambioEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    MultimonedaService,
    TransformDto,
    {
      provide: MultimonedaInterfaceRepository,
      useClass: MultimonedaRepository,
    },
  ],
  exports: [MultimonedaService],
})
export class MultimonedaModule {}
