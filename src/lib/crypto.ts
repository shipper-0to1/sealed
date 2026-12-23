/**
 * Sealed — client-side encryption using Web Crypto API.
 * AES-GCM + PBKDF2. Nothing leaves the browser unencrypted.
 */

const ITERATIONS = 250_000;
const KEY_LENGTH = 256;
const IV_LENGTH = 12;

function bufToB64(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function deriveKey(
  passphrase: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: KEY_LENGTH },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encrypt(
  plaintext: string,
  passphrase: string
): Promise<{ ciphertext: string; iv: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const key = await deriveKey(passphrase, salt);
  const enc = new TextEncoder();
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(plaintext)
  );
  return {
    ciphertext: bufToB64(cipher),
    iv: bufToB64(iv.buffer),
    salt: bufToB64(salt.buffer),
  };
}

export async function decrypt(
  ciphertext: string,
  iv: string,
  salt: string,
  passphrase: string
): Promise<string> {
  const key = await deriveKey(passphrase, new Uint8Array(b64ToBuf(salt)));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(b64ToBuf(iv)) },
    key,
    b64ToBuf(ciphertext)
  );
  return new TextDecoder().decode(plain);
}

/** Quick integrity check — encrypt a known string and store the seal. */
export async function createSeal(passphrase: string): Promise<string> {
  const { ciphertext, iv, salt } = await encrypt('SEALED_OK', passphrase);
  return JSON.stringify({ ciphertext, iv, salt });
}

export async function verifySeal(
  seal: string,
  passphrase: string
): Promise<boolean> {
  try {
    const { ciphertext, iv, salt } = JSON.parse(seal);
    const result = await decrypt(ciphertext, iv, salt, passphrase);
    return result === 'SEALED_OK';
  } catch {
    return false;
  }
}
