import { BadRequestException, Injectable } from '@nestjs/common';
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

const PRODUCCION = ['prod', 'production'];
const DESARROLLO = ['dev', 'development', 'test'];
const LARGO_ETIQUETA = 16;

/**
 * Formato de la cabecera, tres partes en base64 unidas por puntos:
 * clave AES-256 cifrada con RSA-OAEP(SHA-256) . IV de 12 bytes .
 * JSON cifrado con AES-256-GCM seguido de su etiqueta de 16 bytes.
 */
@Injectable()
export class CifradoService {
  /** false solo en desarrollo con ENCRYPTION_ENABLED=false. */
  readonly altoImpactoObligatorio: boolean;
  private readonly privada: KeyObject;
  private readonly publica: { clavePublica: string; id: string };

  // La configuración se lee al arrancar: si está mal, la app no levanta.
  constructor() {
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

  descifrar(cabecera: string): Record<string, unknown> {
    try {
      const partes = cabecera.split('.');
      if (partes.length !== 3) throw new Error();
      const [claveCifrada, iv, datos] = partes.map((parte) =>
        Buffer.from(parte, 'base64'),
      );
      if (iv.length !== 12 || datos.length <= LARGO_ETIQUETA) throw new Error();

      const clave = privateDecrypt(
        {
          key: this.privada,
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        claveCifrada,
      );
      const aes = createDecipheriv('aes-256-gcm', clave, iv, {
        authTagLength: LARGO_ETIQUETA,
      });
      aes.setAuthTag(datos.subarray(-LARGO_ETIQUETA));
      const json = Buffer.concat([
        aes.update(datos.subarray(0, -LARGO_ETIQUETA)),
        aes.final(),
      ]).toString('utf8');

      const valor = JSON.parse(json);
      if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
        throw new Error();
      }
      return valor;
    } catch {
      // Mismo mensaje para todo: no se revela qué falló.
      throw new BadRequestException('Solicitud no válida');
    }
  }
}
