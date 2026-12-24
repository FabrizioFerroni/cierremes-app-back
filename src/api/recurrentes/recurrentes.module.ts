import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransformDto } from '@/shared/utils';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { RecurrenteEntity } from './entity/recurrente.entity';
import { RecurrentesController } from './controller/recurrentes.controller';
import { RecurrenteRepository } from './repository/recurrente.repository';
import { RecurrenteInterfaceRepository } from './repository/recurrente.interface.repository';
import { RecurrentesService } from './service/recurrentes.service';
import { ScheduleModule } from '@nestjs/schedule';
import {
  TareaRecurrentes,
  tareaRecurrentesHabilitada,
} from './tarea/tarea-recurrentes';

const conTarea = tareaRecurrentesHabilitada();

@Module({
  controllers: [RecurrentesController],
  imports: [
    TypeOrmModule.forFeature([RecurrenteEntity]),
    UsuarioModule,
    CoreModule,
    ...(conTarea ? [ScheduleModule.forRoot()] : []),
  ],
  providers: [
    RecurrentesService,
    TransformDto,
    { provide: RecurrenteInterfaceRepository, useClass: RecurrenteRepository },
    ...(conTarea ? [TareaRecurrentes] : []),
  ],
  exports: [RecurrentesService],
})
export class RecurrentesModule {}
