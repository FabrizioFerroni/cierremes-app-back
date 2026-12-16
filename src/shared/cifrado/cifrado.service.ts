import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { Cache } from 'cache-manager';
import {
  constants,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  KeyObject,
  privateDecrypt,
} from 'crypto';
import { readFileSync } from 'fs';
import { configApp } from '@/config/app/config.app';
import { MotivoCifrado, registrarEvento } from '@/shared/registro/eventos-auth';

/** Error interno: solo lleva el motivo genérico para el log, nunca contenido. */
class Rechazo extends Error {
  constructor(readonly motivo: MotivoCifrado) {
    super(motivo);
  }
}

const PRODUCCION = ['prod', 'production'];
const DESARROLLO = ['dev', 'development', 'test'];
const LARGO_ETIQUETA = 16;
const LARGO_CLAVE_AES = 32;
const LARGO_IV = 12;
/** Un ts más viejo que esto, o en el futuro, se rechaza. */
export const VENTANA_MS = 2 * 60_000;
/** Diferencia de reloj tolerada entre navegador y servidor. */
const ADELANTO_TOLERADO_MS = 5_000;
const NONCE_MIN = 16;
const NONCE_MAX = 128;
const ESPERA_MAXIMA_MS = 300;
const PAUSA_TRAS_FALLO_MS = 5_000;

/**
 * Formato de la cabecera, tres partes en base64 unidas por puntos:
 * clave AES-256 cifrada con RSA-OAEP(SHA-256) . IV de 12 bytes .
 * JSON cifrado con AES-256-GCM seguido de su etiqueta de 16 bytes.
 * El JSON lleva además `ts` (milisegundos) y `nonce` (único por petición):
 * contra repetición se acepta solo un ts de los últimos 2 minutos y cada nonce
 * una vez. Los usados se guardan en memoria y, si hay, en Redis.
 */
@Injectable()
export class CifradoService {
  /** false solo en desarrollo con ENCRYPTION_ENABLED=false. */
  readonly altoImpactoObligatorio: boolean;
  private readonly privada: KeyObject;
  private readonly publica: { clavePublica: string; id: string };
  private readonly logger = new Logger(CifradoService.name);
  private readonly usados = new Map<string, number>();
  private pausadaHasta = 0;

  // La configuración se lee al arrancar: si está mal, la app no levanta.
  constructor(
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
  ) {
    const entorno = process.env.NODE_ENV;
    const desactivado =
      process.env.ENCRYPTION_ENABLED?.trim().toLowerCase() === 'false';

    if (desactivado && PRODUCCION.includes(entorno)) {
      throw new Error('ENCRYPTION_ENABLED=false no está permitido en prod');
    }
    this.altoImpactoObligatorio = !(
      desactivado && DESARROLLO.includes(entorno)
    );

    const { pathPrivateKey, passPrivateKey } = configApp();
    try {
      this.privada = createPrivateKey({
        key: readFileSync(pathPrivateKey, 'utf8'),
        passphrase: passPrivateKey,
      });
    } catch {
      throw new Error(
        'No se pudo leer la clave privada: revisar PATH_PRIVATE_KEY y PASSWORD_PRIVATE_KEY',
      );
    }

    const clavePublica = createPublicKey(this.privada)
      .export({ type: 'spki', format: 'pem' })
      .toString();
    this.publica = {
      clavePublica,
      id: createHash('sha256').update(clavePublica).digest('hex').slice(0, 16),
    };
  }

  clavePublica() {
    return this.publica;
  }

  async descifrar(cabecera: string): Promise<Record<string, unknown>> {
    try {
      const { ts, nonce, ...datos } = this.abrir(cabecera);
      const ahora = Date.now();
      if (typeof ts !== 'number' || !Number.isInteger(ts)) {
        throw new Rechazo('formato');
      }
      if (ts < ahora - VENTANA_MS || ts > ahora + ADELANTO_TOLERADO_MS) {
        throw new Rechazo('ts_vencido');
      }
      if (
        typeof nonce !== 'string' ||
        nonce.length < NONCE_MIN ||
        nonce.length > NONCE_MAX
      ) {
        throw new Rechazo('formato');
      }
      if (!(await this.registrarNonce(nonce))) {
        throw new Rechazo('nonce_repetido');
      }
      return datos;
    } catch (error) {
      this.rechazar(error instanceof Rechazo ? error.motivo : 'formato');
    }
  }

  /** Mismo mensaje para todo: no se revela qué falló. Solo el log sabe el motivo. */
  rechazar(motivo: MotivoCifrado): never {
    registrarEvento({ evento: 'cifrado_rechazado', motivo });
    throw new BadRequestException('Solicitud no válida');
  }

  private abrir(cabecera: string): Record<string, unknown> {
    const partes = cabecera.split('.');
    if (partes.length !== 3) throw new Rechazo('formato');
    const [claveCifrada, iv, datos] = partes.map((parte) =>
      Buffer.from(parte, 'base64'),
    );
    if (iv.length !== LARGO_IV || datos.length <= LARGO_ETIQUETA) {
      throw new Rechazo('formato');
    }

    let clave: Buffer;
    try {
      clave = privateDecrypt(
        {
          key: this.privada,
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        claveCifrada,
      );
    } catch {
      throw new Rechazo('clave_no_valida');
    }
    if (clave.length !== LARGO_CLAVE_AES) throw new Rechazo('clave_no_valida');

    const aes = createDecipheriv('aes-256-gcm', clave, iv, {
      authTagLength: LARGO_ETIQUETA,
    });
    aes.setAuthTag(datos.subarray(-LARGO_ETIQUETA));
    let valor: unknown;
    try {
      const json = Buffer.concat([
        aes.update(datos.subarray(0, -LARGO_ETIQUETA)),
        aes.final(),
      ]).toString('utf8');
      valor = JSON.parse(json);
    } catch {
      throw new Rechazo('formato');
    }
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
      throw new Rechazo('formato');
    }
    return valor as Record<string, unknown>;
  }

  /**
   * true si el nonce es nuevo. La memoria local siempre cuenta; Redis añade
   * las demás instancias y, si falla o tarda, no bloquea (solo avisa).
   */
  private async registrarNonce(nonce: string): Promise<boolean> {
    const ahora = Date.now();
    for (const [usado, vence] of this.usados) {
      if (vence <= ahora) this.usados.delete(usado);
    }
    if (this.usados.has(nonce)) return false;
    this.usados.set(nonce, ahora + VENTANA_MS);

    if (!this.cache || ahora < this.pausadaHasta) return true;
    const clave = `cifrado:nonce:${nonce}`;
    try {
      const nuevo = await this.limitar(this.reservar(clave));
      return nuevo;
    } catch {
      this.pausadaHasta = Date.now() + PAUSA_TRAS_FALLO_MS;
      // Sin datos de la petición: solo el hecho.
      this.logger.warn(
        'Redis no responde: los nonces se controlan solo en esta instancia',
      );
      return true;
    }
  }

  /** Atómico (SET NX) con Redis; con otro almacén, leer y guardar. */
  private async reservar(clave: string): Promise<boolean> {
    const cliente = (this.cache.store as { client?: any }).client;
    if (cliente?.set) {
      const respuesta = await cliente.set(clave, '1', {
        NX: true,
        PX: VENTANA_MS,
      });
      return respuesta !== null;
    }
    if (await this.cache.get(clave)) return false;
    await this.cache.set(clave, '1', VENTANA_MS);
    return true;
  }

  private limitar<T>(promesa: Promise<T>): Promise<T> {
    let temporizador: NodeJS.Timeout;
    const limite = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(
        () => rechazar(new Error('tiempo agotado')),
        ESPERA_MAXIMA_MS,
      );
    });
    return Promise.race([promesa, limite]).finally(() =>
      clearTimeout(temporizador),
    );
  }
}
