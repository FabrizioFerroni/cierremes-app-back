import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { instanceToPlain } from 'class-transformer';
import { randomUUID } from 'crypto';
import { registrarCache } from '../registro/eventos-datos';
import { TTL_CACHE_MS } from './redis.store';

export type GrupoCache = 'cuentas' | 'movimientos' | 'categorias';

const ESPERA_MAXIMA_MS = 300;
const PAUSA_TRAS_FALLO_MS = 5000;

/**
 * Caché de lectura por usuario. `cuentas:{userId}` guarda una versión y los
 * datos cuelgan de ella: borrar esa clave invalida todas las páginas, incluso
 * las que una lectura en curso escriba después. Si Redis falla o tarda, se lee
 * de PostgreSQL.
 */
@Injectable()
export class CacheLecturaService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheLecturaService.name);
  private pausadaHasta = 0;

  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  async leer<T>(
    grupo: GrupoCache,
    usuarioId: string,
    detalle: string,
    cargar: () => Promise<T>,
  ): Promise<T> {
    const indice = `${grupo}:${usuarioId}`;
    let clave: string;

    if (Date.now() < this.pausadaHasta) {
      registrarCache('cache_omitida', grupo, usuarioId);
    } else {
      try {
        let version = await this.limitar(this.cache.get<string>(indice));
        if (!version) {
          version = randomUUID();
          await this.limitar(this.cache.set(indice, version, TTL_CACHE_MS));
        }
        clave = `${indice}:${version}:${detalle}`;
        const guardado = await this.limitar(this.cache.get<T>(clave));
        if (guardado) {
          registrarCache('cache_acierto', grupo, usuarioId);
          return guardado;
        }
        registrarCache('cache_fallo', grupo, usuarioId);
      } catch (error) {
        this.pausar(error);
        registrarCache('cache_omitida', grupo, usuarioId);
        clave = undefined;
      }
    }

    // La misma forma que devuelve la API: sin campos excluidos (usuario, etc.).
    const datos = instanceToPlain(await cargar()) as T;

    if (clave) {
      try {
        await this.limitar(this.cache.set(clave, datos, TTL_CACHE_MS));
      } catch (error) {
        this.pausar(error);
      }
    }

    return datos;
  }

  /** Se llama después de escribir en la base; nunca hace fallar la escritura. */
  async invalidar(usuarioId: string, ...grupos: GrupoCache[]) {
    for (const grupo of grupos) {
      try {
        await this.limitar(this.cache.del(`${grupo}:${usuarioId}`));
        registrarCache('cache_invalidado', grupo, usuarioId);
      } catch (error) {
        this.pausar(error);
        registrarCache('cache_omitida', grupo, usuarioId);
      }
    }
  }

  async onModuleDestroy() {
    const { client } = this.cache.store as {
      client?: { disconnect: () => Promise<void> };
    } & Cache['store'];
    await client?.disconnect().catch(() => undefined);
  }

  private pausar(error: Error) {
    if (Date.now() >= this.pausadaHasta) {
      this.logger.warn(`Caché omitida: ${error.message}`);
    }
    this.pausadaHasta = Date.now() + PAUSA_TRAS_FALLO_MS;
  }

  private async limitar<T>(operacion: Promise<T>): Promise<T> {
    let reloj: NodeJS.Timeout;
    const limite = new Promise<never>((_, reject) => {
      reloj = setTimeout(
        () => reject(new Error('Redis no responde')),
        ESPERA_MAXIMA_MS,
      );
    });
    try {
      return await Promise.race([operacion, limite]);
    } finally {
      clearTimeout(reloj);
    }
  }
}
