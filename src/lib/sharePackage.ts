import { PBKDF2_ITERATIONS } from './crypto';

export const TCS1_MAGIC = 'TCS1';
const SALT_LEN = 16;
const IV_LEN = 12;

export interface SharePackagePayload {
  name: string;
  mimeType: string;
  data: Uint8Array;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveShareKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function generateStrongPassphrase(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = new Uint8Array(16);
  crypto.getRandomValues(rand);
  const chars = Array.from(rand, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

/**
 * Encrypts a single file into a zero-server TCS1 (.tcv) container:
 * [4B magic "TCS1"][16B salt][12B IV][AES-256-GCM ciphertext of (4B metaLen + JSON meta + file bytes)]
 */
export async function createSharePackage(
  payload: SharePackagePayload,
  passphrase: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<Uint8Array> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters');
  }
  const enc = new TextEncoder();
  const salt = new Uint8Array(SALT_LEN);
  const iv = new Uint8Array(IV_LEN);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const metaBytes = enc.encode(
    JSON.stringify({
      name: payload.name,
      mimeType: payload.mimeType || 'application/octet-stream',
      size: payload.data.byteLength,
    }),
  );

  const plaintext = new Uint8Array(4 + metaBytes.byteLength + payload.data.byteLength);
  new DataView(plaintext.buffer).setUint32(0, metaBytes.byteLength, false);
  plaintext.set(metaBytes, 4);
  plaintext.set(payload.data, 4 + metaBytes.byteLength);

  const key = await deriveShareKey(passphrase, salt, iterations);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plaintext)),
  );

  const out = new Uint8Array(4 + SALT_LEN + IV_LEN + ciphertext.byteLength);
  out.set(enc.encode(TCS1_MAGIC), 0);
  out.set(salt, 4);
  out.set(iv, 4 + SALT_LEN);
  out.set(ciphertext, 4 + SALT_LEN + IV_LEN);
  return out;
}

export async function openSharePackage(
  bytes: Uint8Array,
  passphrase: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<SharePackagePayload> {
  if (bytes.byteLength < 4 + SALT_LEN + IV_LEN + 16) {
    throw new Error('Invalid TeleCloud share package (.tcv)');
  }
  const magic = new TextDecoder().decode(bytes.slice(0, 4));
  if (magic !== TCS1_MAGIC) {
    throw new Error('Invalid TeleCloud share package header');
  }

  const salt = bytes.slice(4, 4 + SALT_LEN);
  const iv = bytes.slice(4 + SALT_LEN, 4 + SALT_LEN + IV_LEN);
  const ciphertext = bytes.slice(4 + SALT_LEN + IV_LEN);

  const key = await deriveShareKey(passphrase, salt, iterations);
  let plaintext: Uint8Array;
  try {
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(ciphertext),
      ),
    );
  } catch {
    throw new Error('Wrong passphrase or corrupted .tcv package');
  }

  if (plaintext.byteLength < 4) {
    throw new Error('Corrupted .tcv payload');
  }
  const metaLen = new DataView(plaintext.buffer, plaintext.byteOffset, 4).getUint32(0, false);
  if (4 + metaLen > plaintext.byteLength) {
    throw new Error('Corrupted .tcv metadata');
  }
  const meta = JSON.parse(new TextDecoder().decode(plaintext.slice(4, 4 + metaLen))) as {
    name?: string;
    mimeType?: string;
  };
  const data = plaintext.slice(4 + metaLen);
  return {
    name: meta.name || 'decrypted-file',
    mimeType: meta.mimeType || 'application/octet-stream',
    data,
  };
}
