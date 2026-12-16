import { randomUUID } from 'crypto';
import { CifradoService } from '@/shared/cifrado/cifrado.service';
import { BadRequestException } from '@nestjs/common';
import { constants, createCipheriv, publicEncrypt, webcrypto } from 'crypto';

const { subtle } = webcrypto;
const b64 = (b: ArrayBuffer | Uint8Array) =>
  Buffer.from(b as ArrayBuffer).toString('base64');

/** Cifra como un navegador con WebCrypto, siguiendo FR-20. */
async function cifrarConWebCrypto(
  datos: object,
  pem: string,
  variante: 'std' | 'url',
) {
  const der = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  const publica = await subtle.importKey(
    'spki',
    der,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );
  const aes = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
  ]);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const cifrado = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    aes,
    new TextEncoder().encode(
      JSON.stringify({ ...datos, ts: Date.now(), nonce: randomUUID() }),
    ),
  );
  const clave = await subtle.encrypt(
    { name: 'RSA-OAEP' },
    publica,
    await subtle.exportKey('raw', aes),
  );
  const partes = [clave, iv, cifrado];
  return variante === 'url'
    ? partes
        .map((p) => Buffer.from(p as ArrayBuffer).toString('base64url'))
        .join('.')
    : partes.map(b64).join('.');
}

/** Lo que manda hoy el frontend (cifrate-data.ts): RSA-OAEP con SHA-1, AES-ECB y 2 partes. */
function cifrarComoElFrontendActual(datos: object, pem: string) {
  const palabra = 'A'.repeat(32);
  const rsa = publicEncrypt(
    { key: pem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' },
    Buffer.from(palabra),
  );
  const aes = createCipheriv('aes-256-ecb', Buffer.from(palabra), null);
  const datosCifrados = Buffer.concat([
    aes.update(JSON.stringify(datos), 'utf8'),
    aes.final(),
  ]);
  return `${rsa.toString('base64')}.${datosCifrados.toString('base64')}`;
}

describe('Contrato de X-Client-Data (FR-20) con un cliente real', () => {
  const servicio = () => new CifradoService();

  it.each(['std', 'url'] as const)(
    'descifra lo que arma WebCrypto (base64 %s)',
    async (variante) => {
      const s = servicio();
      const cabecera = await cifrarConWebCrypto(
        { email: 'a@b.c' },
        s.clavePublica().clavePublica,
        variante,
      );
      expect(await s.descifrar(cabecera)).toEqual({ email: 'a@b.c' });
    },
  );

  it('rechaza el formato viejo del frontend (RSA-OAEP SHA-1 + AES-ECB, 2 partes)', async () => {
    const s = servicio();
    const cabecera = cifrarComoElFrontendActual(
      { email: 'a@b.c' },
      s.clavePublica().clavePublica,
    );
    await expect(s.descifrar(cabecera)).rejects.toThrow(BadRequestException);
  });
});

describe('X-Client-Data por HTTP: el payload viaja en la cabecera y llega como body', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { crearApp, crearPersona } = require('../support/app');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { cifrar } = require('../support/cifrado');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const bcrypt = require('bcrypt');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const request = require('supertest');
  let app: any;
  let email: string;
  const CLAVE = 'Clave-De-Prueba-1234';

  beforeAll(async () => {
    const creada = await crearApp();
    app = creada.app;
    const p = await crearPersona(app, creada.db);
    email = p.email;
    await creada.db
      .getRepository('UsuarioEntity')
      .update(p.id, { password: await bcrypt.hash(CLAVE, 10) });
  });
  afterAll(() => app.close());

  const entrar = (nombre: string, valor: string) =>
    request(app.getHttpServer()).post('/auth/iniciarsesion').set(nombre, valor);

  it.each(['X-Client-Data', 'x-client-data'])(
    'login con la cabecera %s: llega el body descifrado',
    async (nombre) => {
      await entrar(nombre, cifrar({ email, password: CLAVE })).expect(200);
    },
  );

  it('con otro nombre de cabecera (basic, X-Client-Dato) responde 400', async () => {
    const valor = cifrar({ email, password: CLAVE });
    await entrar('basic', valor).expect(400);
    await entrar('X-Client-Dato', valor).expect(400);
  });
});
