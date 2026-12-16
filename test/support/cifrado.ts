import {
  constants,
  createCipheriv,
  createPrivateKey,
  createPublicKey,
  publicEncrypt,
  randomBytes,
} from 'crypto';
import { readFileSync } from 'fs';

/** La clave pública que corresponde a la privada de prueba. */
export const publicaDeTest = () =>
  createPublicKey(
    createPrivateKey({
      key: readFileSync(process.env.PATH_PRIVATE_KEY, 'utf8'),
      passphrase: process.env.PASSWORD_PRIVATE_KEY,
    }),
  )
    .export({ type: 'spki', format: 'pem' })
    .toString();

/** Lo mismo que hace el frontend para armar X-Client-Data. */
export function cifrar(
  datos: unknown,
  publica = publicaDeTest(),
  opciones: {
    /** Si es null, el payload no lleva ts / nonce. */
    ts?: number | null;
    nonce?: string | null;
    bytesClave?: 16 | 24 | 32;
    bytesIv?: number;
  } = {},
) {
  const { ts = Date.now(), nonce = randomBytes(16).toString('hex') } = opciones;
  const clave = randomBytes(opciones.bytesClave ?? 32);
  const iv = randomBytes(opciones.bytesIv ?? 12);
  const aes = createCipheriv(
    `aes-${clave.length * 8}-gcm` as 'aes-256-gcm',
    clave,
    iv,
  );
  // Un arreglo se manda tal cual: es el caso "no es un objeto".
  const payload = Array.isArray(datos)
    ? datos
    : {
        ...(datos as object),
        ...(ts === null ? {} : { ts }),
        ...(nonce === null ? {} : { nonce }),
      };
  const cifrado = Buffer.concat([
    aes.update(JSON.stringify(payload), 'utf8'),
    aes.final(),
    aes.getAuthTag(),
  ]);
  const claveCifrada = publicEncrypt(
    {
      key: publica,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    clave,
  );
  return [claveCifrada, iv, cifrado]
    .map((parte) => parte.toString('base64'))
    .join('.');
}
