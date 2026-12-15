import { configApp } from '@/config/app/config.app';
import { Logger } from '@nestjs/common';
import { redisInsStore } from 'cache-manager-redis-yet';
import { createClient, RedisClientType } from 'redis';

/** Vencimiento de la caché: red de seguridad además de la invalidación. */
export const TTL_CACHE_MS = 60_000;

/**
 * Store de Redis que no bloquea el arranque: conecta en segundo plano y, sin
 * conexión, los comandos fallan enseguida en vez de quedar en cola.
 */
export function crearStoreRedis() {
  const logger = new Logger('Redis');
  const { host, port, username, password } = configApp().redis;
  const client = createClient({
    socket: {
      host,
      port,
      reconnectStrategy: (intentos) => Math.min(intentos * 200, 5000),
    },
    username: username || undefined,
    password: password || undefined,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 1000,
  }) as RedisClientType;

  let avisado = false;
  client.on('error', (error: Error) => {
    if (!avisado) logger.warn(`Redis no disponible: ${error.message}`);
    avisado = true;
  });
  client.on('ready', () => {
    avisado = false;
    logger.log('Redis conectado');
  });
  client.connect().catch(() => undefined);

  return redisInsStore(client, { ttl: TTL_CACHE_MS });
}
