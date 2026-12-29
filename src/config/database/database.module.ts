import { CompraTarjetaEntity } from '@/api/tarjetas/entity/compra-tarjeta.entity';
import { AjusteEntity } from '@/api/ajustes/entity/ajuste.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { configApp } from '../app/config.app';
import { Logger as NestLogger, Module } from '@nestjs/common';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { ConfigModule } from '@nestjs/config';
import { CuentaEntity } from '@/api/cuentas/entity/cuenta.entity';
import BDFileLogs from './logger/BDFileLog';
import { CategoriaEntity } from '@/api/categorias/entity/categoria.entyty';
import { MovimientoEntity } from '@/api/movimientos/entity/movimientos.entity';
import { PresupuestoEntity } from '@/api/presupuestos/entity/presupuesto.entity';
import { TipoCambioEntity } from '@/api/multimoneda/entity/tipo-cambio.entity';
import { RecurrenteEntity } from '@/api/recurrentes/entity/recurrente.entity';
import { TokenEntity } from '@/api/token/entity/token.entity';
import { VerificadorMigraciones } from './verificador-migraciones.service';

@Module({
  providers: [VerificadorMigraciones],
  imports: [
    ConfigModule.forRoot({
      isGlobal: false,
      envFilePath: [`${process.cwd()}/.env.${process.env.NODE_ENV}.local`],
      load: [configApp],
    }),
    // DATABASE_TYPE
    TypeOrmModule.forRootAsync({
      useFactory: async () => ({
        type: 'postgres',
        host: configApp().database.host,
        port: configApp().database.port,
        username: configApp().database.username,
        password: configApp().database.password,
        database: configApp().database.database,
        entities: [
          UsuarioEntity,
          CuentaEntity,
          CategoriaEntity,
          MovimientoEntity,
          AjusteEntity,
          CompraTarjetaEntity,
          RecurrenteEntity,
          PresupuestoEntity,
          TipoCambioEntity,
          TokenEntity,
        ],
        // El esquema solo cambia por migraciones.
        synchronize: false,
        // Las reglas de fecha (FR-03) usan current_date: tiene que ser el día
        // local, no el de UTC.
        extra: {
          options: `-c TimeZone=${
            process.env.DATABASE_ZONA_HORARIA || 'America/Argentina/Cordoba'
          }`,
        },
        verboseRetryLog: true,
        logging:
          configApp().env === 'development'
            ? 'all'
            : ['error', 'warn', 'schema'],
        logger: new BDFileLogs(new NestLogger()),
      }),
    }),
  ],
})
export class DatabaseModule {}
