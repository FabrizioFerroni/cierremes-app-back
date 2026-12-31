import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { TarjetasController } from './controller/tarjetas.controller';
import { CompraTarjetaEntity } from './entity/compra-tarjeta.entity';
import { TarjetaInterfaceRepository } from './repository/tarjeta.interface.repository';
import { TarjetaRepository } from './repository/tarjeta.repository';
import { CalendarioTarjetaService } from './service/calendario-tarjeta.service';
import { CompraTarjetaService } from './service/compra-tarjeta.service';
import { ResumenTarjetaService } from './service/resumen-tarjeta.service';
import { PagoTarjetaService } from './service/pago-tarjeta.service';
import { SuscripcionTarjetaService } from './service/suscripcion-tarjeta.service';

@Module({
  controllers: [TarjetasController],
  imports: [
    TypeOrmModule.forFeature([CompraTarjetaEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [
    CompraTarjetaService,
    SuscripcionTarjetaService,
    PagoTarjetaService,
    ResumenTarjetaService,
    CalendarioTarjetaService,
    {
      provide: TarjetaInterfaceRepository,
      useClass: TarjetaRepository,
    },
  ],
})
export class TarjetasModule {}
