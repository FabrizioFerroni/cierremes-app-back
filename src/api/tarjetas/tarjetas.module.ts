import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { tmpdir } from 'os';
import { join } from 'path';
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
import { DiferenciaConciliacionResumenEntity } from './conciliacion/entity/diferencia-conciliacion-resumen.entity';
import { ConciliacionResumenEntity } from './conciliacion/entity/conciliacion-resumen.entity';
import { ARCHIVO_CONCILIACION_REPOSITORIO } from './conciliacion/repository/archivo-conciliacion.repository';
import { ConciliacionInterfaceRepository } from './conciliacion/repository/conciliacion.interface.repository';
import { ConciliacionRepository } from './conciliacion/repository/conciliacion.repository';
import { ArchivoConciliacionService } from './conciliacion/service/archivo-conciliacion.service';
import { ConciliacionService } from './conciliacion/service/conciliacion.service';
import { PurgaConciliacionTarea } from './conciliacion/tarea/purga-conciliacion.tarea';
import { DIRECTORIO_CONCILIACION } from './conciliacion/types/conciliacion.type';
import { tareaRecurrentesHabilitada } from '../recurrentes/tarea/tarea-recurrentes';
import { SuscripcionTarjetaService } from './service/suscripcion-tarjeta.service';

const conTarea = tareaRecurrentesHabilitada();

@Module({
  controllers: [TarjetasController],
  imports: [
    TypeOrmModule.forFeature([
      CompraTarjetaEntity,
      ConciliacionResumenEntity,
      DiferenciaConciliacionResumenEntity,
    ]),
    UsuarioModule,
    CoreModule,
    ...(conTarea ? [ScheduleModule.forRoot()] : []),
  ],
  providers: [
    CompraTarjetaService,
    SuscripcionTarjetaService,
    PagoTarjetaService,
    ResumenTarjetaService,
    CalendarioTarjetaService,
    ConciliacionService,
    ArchivoConciliacionService,
    {
      provide: DIRECTORIO_CONCILIACION,
      useFactory: () =>
        process.env.CONCILIACION_DIRECTORIO ??
        join(tmpdir(), 'cierremes-conciliaciones'),
    },
    {
      provide: ConciliacionInterfaceRepository,
      useClass: ConciliacionRepository,
    },
    {
      provide: ARCHIVO_CONCILIACION_REPOSITORIO,
      useExisting: ConciliacionInterfaceRepository,
    },
    ...(conTarea ? [PurgaConciliacionTarea] : []),
    {
      provide: TarjetaInterfaceRepository,
      useClass: TarjetaRepository,
    },
  ],
})
export class TarjetasModule {}
