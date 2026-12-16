import {
  ClassSerializerInterceptor,
  MiddlewareConsumer,
  Module,
  NestModule,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { configApp } from './config/app/config.app';
import { validarEntorno } from './config/app/validar-entorno';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CoreModule } from './core/core.module';
import { ApiModule } from './api/api.module';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { CustomExceptionFilter } from './shared/filters/exceptions.filter';
import { ResponseInterceptor } from './shared/intenceptors/response.interceptor';
import { DatabaseModule } from './config/database/database.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AuthModule } from './auth/auth.module';
import { CifradoModule } from './shared/cifrado/cifrado.module';
import { CacheLecturaModule } from './shared/cache/cache-lectura.module';
import { PeticionesMiddleware } from './shared/registro/peticiones.middleware';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`${process.cwd()}/.env.${process.env.NODE_ENV}.local`],
      load: [configApp],
      validate: validarEntorno,
    }),

    EventEmitterModule.forRoot({
      verboseMemoryLeak: true,
      maxListeners: 1,
      ignoreErrors: false,
    }),

    ServeStaticModule.forRootAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async () => [
        {
          rootPath: join(__dirname, '..', 'swagger-static'),
          serveRoot: configApp().env === 'development' ? '/' : '/swagger',
        },
      ],
    }),

    ThrottlerModule.forRootAsync({
      useFactory: async () => [
        {
          ttl: configApp().ttl,
          limit: configApp().limit,
        },
      ],
    }),

    CifradoModule,
    CacheLecturaModule,
    CoreModule,
    ApiModule,
    DatabaseModule,
    AuthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_FILTER,
      useClass: CustomExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ClassSerializerInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(PeticionesMiddleware).forRoutes('*');
  }
}
