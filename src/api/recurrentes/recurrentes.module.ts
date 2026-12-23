import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CoreModule } from '@/core/core.module';
import { UsuarioModule } from '../usuario/usuario.module';
import { RecurrenteEntity } from './entity/recurrente.entity';
import { RecurrentesController } from './controller/recurrentes.controller';
import { RecurrentesService } from './service/recurrentes.service';

@Module({
  controllers: [RecurrentesController],
  imports: [
    TypeOrmModule.forFeature([RecurrenteEntity]),
    UsuarioModule,
    CoreModule,
  ],
  providers: [RecurrentesService],
  exports: [RecurrentesService],
})
export class RecurrentesModule {}
