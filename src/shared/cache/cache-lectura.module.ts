import { CacheModule } from '@nestjs/cache-manager';
import { Global, Module } from '@nestjs/common';
import { CacheLecturaService } from './cache-lectura.service';
import { crearStoreRedis } from './redis.store';

@Global()
@Module({
  imports: [
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: () => ({ store: crearStoreRedis() }),
    }),
  ],
  providers: [CacheLecturaService],
  exports: [CacheLecturaService],
})
export class CacheLecturaModule {}
