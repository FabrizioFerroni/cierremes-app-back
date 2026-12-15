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
export function cifrar(datos: unknown, publica = publicaDeTest()) {
  const clave = randomBytes(32);
  const iv = randomBytes(12);
  const aes = createCipheriv('aes-256-gcm', clave, iv);
  const cifrado = Buffer.concat([
    aes.update(JSON.stringify(datos), 'utf8'),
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
