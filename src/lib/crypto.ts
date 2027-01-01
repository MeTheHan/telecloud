import type { VaultConfig } from '../types/drive';

export const TCV1_MAGIC = 'TCV1';
export const TCV1_DEFAULT_FRAME_SIZE = 4 * 1024 * 1024;
export const PBKDF2_ITERATIONS = 310_000;

const CANARY_TOKEN = 'TELECLOUD_VAULT_OK_V1';
const HEADER_SIZE = 4 + 16 + 4 + 4; // 28 bytes

export type VaultErrorCode = 'WRONG_PASSWORD' | 'INVALID_FORMAT' | 'CORRUPTED_FRAME';

export class VaultError extends Error {
  readonly code: VaultErrorCode;

  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

export interface VaultItemMetadata {
  name: string;
  mimeType: string;
  thumbnailBase64?: string;
  tags?: string[];
  sha256?: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveMasterKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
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

async function encryptSmallJson(masterKey: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      masterKey,
      toArrayBuffer(encoded),
    ),
  );
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return toBase64(combined);
}

async function decryptSmallJson(masterKey: CryptoKey, b64: string): Promise<string> {
  let combined: Uint8Array;
  try {
    combined = fromBase64(b64);
  } catch {
    throw new VaultError('INVALID_FORMAT', 'Invalid base64 payload');
  }
  if (combined.length < 13) {
    throw new VaultError('INVALID_FORMAT', 'Encrypted payload too short');
  }
  const iv = combined.slice(0, 12);
  const cipher = combined.slice(12);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    masterKey,
    toArrayBuffer(cipher),
  );
  return new TextDecoder().decode(plain);
}

export async function createVaultConfig(
  password: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<{ config: VaultConfig; masterKey: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const masterKey = await deriveMasterKey(password, salt, iterations);
  const canary = await encryptSmallJson(masterKey, CANARY_TOKEN);
  return {
    config: {
      enabled: true,
      salt: toBase64(salt),
      iterations,
      canary,
    },
    masterKey,
  };
}

export async function unlockVault(password: string, config: VaultConfig): Promise<CryptoKey> {
  const salt = fromBase64(config.salt);
  const masterKey = await deriveMasterKey(password, salt, config.iterations);
  try {
    const token = await decryptSmallJson(masterKey, config.canary);
    if (token !== CANARY_TOKEN) {
      throw new VaultError('WRONG_PASSWORD', 'Vault canary mismatch');
    }
    return masterKey;
  } catch (err) {
    if (err instanceof VaultError && err.code === 'WRONG_PASSWORD') throw err;
    throw new VaultError('WRONG_PASSWORD', 'Incorrect Vault password');
  }
}

export async function encryptVaultMetadata(
  masterKey: CryptoKey,
  meta: VaultItemMetadata,
): Promise<string> {
  return encryptSmallJson(masterKey, JSON.stringify(meta));
}

export async function decryptVaultMetadata(
  masterKey: CryptoKey,
  encryptedMeta: string,
): Promise<VaultItemMetadata> {
  try {
    const json = await decryptSmallJson(masterKey, encryptedMeta);
    return JSON.parse(json) as VaultItemMetadata;
  } catch (err) {
    if (err instanceof VaultError) throw err;
    throw new VaultError('CORRUPTED_FRAME', 'Failed to decrypt Vault metadata');
  }
}

async function deriveFrameNonce(fileSalt: Uint8Array, frameIndex: number): Promise<Uint8Array> {
  const input = new Uint8Array(fileSalt.length + 4);
  input.set(fileSalt, 0);
  const view = new DataView(input.buffer);
  view.setUint32(fileSalt.length, frameIndex, false);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(input)));
  return hash.slice(0, 12);
}

export async function encryptVaultBuffer(
  masterKey: CryptoKey,
  plain: Uint8Array,
  frameSize: number = TCV1_DEFAULT_FRAME_SIZE,
): Promise<Uint8Array> {
  const fileSalt = crypto.getRandomValues(new Uint8Array(16));
  const totalFrames = plain.length === 0 ? 0 : Math.ceil(plain.length / frameSize);
  const encryptedFrames: Uint8Array[] = [];
  let payloadBytes = 0;

  for (let i = 0; i < totalFrames; i++) {
    const start = i * frameSize;
    const end = Math.min(start + frameSize, plain.length);
    const slice = plain.subarray(start, end);
    const nonce = await deriveFrameNonce(fileSalt, i);
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(nonce) },
        masterKey,
        toArrayBuffer(slice),
      ),
    );
    encryptedFrames.push(cipher);
    payloadBytes += 4 + cipher.length;
  }

  const out = new Uint8Array(HEADER_SIZE + payloadBytes);
  out.set(new TextEncoder().encode(TCV1_MAGIC), 0);
  out.set(fileSalt, 4);
  const headerView = new DataView(out.buffer);
  headerView.setUint32(20, frameSize, false);
  headerView.setUint32(24, totalFrames, false);

  let offset = HEADER_SIZE;
  for (const frame of encryptedFrames) {
    headerView.setUint32(offset, frame.length, false);
    offset += 4;
    out.set(frame, offset);
    offset += frame.length;
  }

  return out;
}

export async function decryptVaultBuffer(
  masterKey: CryptoKey,
  cipher: Uint8Array,
): Promise<Uint8Array> {
  if (cipher.length < HEADER_SIZE) {
    throw new VaultError('INVALID_FORMAT', 'TCV1 header truncated');
  }
  const magic = new TextDecoder().decode(cipher.subarray(0, 4));
  if (magic !== TCV1_MAGIC) {
    throw new VaultError('INVALID_FORMAT', `Unexpected magic: ${magic}`);
  }

  const fileSalt = cipher.subarray(4, 20);
  const view = new DataView(cipher.buffer, cipher.byteOffset, cipher.byteLength);
  const totalFrames = view.getUint32(24, false);

  const plainFrames: Uint8Array[] = [];
  let totalPlainBytes = 0;
  let offset = HEADER_SIZE;

  for (let i = 0; i < totalFrames; i++) {
    if (offset + 4 > cipher.length) {
      throw new VaultError('INVALID_FORMAT', `Frame ${i} length header truncated`);
    }
    const frameLen = view.getUint32(offset, false);
    offset += 4;
    if (frameLen === 0 || offset + frameLen > cipher.length) {
      throw new VaultError('INVALID_FORMAT', `Frame ${i} payload truncated`);
    }
    const frameCipher = cipher.subarray(offset, offset + frameLen);
    offset += frameLen;

    const nonce = await deriveFrameNonce(fileSalt, i);
    try {
      const plainFrame = new Uint8Array(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(nonce) },
          masterKey,
          toArrayBuffer(frameCipher),
        ),
      );
      plainFrames.push(plainFrame);
      totalPlainBytes += plainFrame.length;
    } catch {
      throw new VaultError('CORRUPTED_FRAME', `Failed to authenticate frame ${i}`);
    }
  }

  if (offset !== cipher.length) {
    throw new VaultError('INVALID_FORMAT', 'Trailing bytes after final TCV1 frame');
  }

  const result = new Uint8Array(totalPlainBytes);
  let writePos = 0;
  for (const frame of plainFrames) {
    result.set(frame, writePos);
    writePos += frame.length;
  }
  return result;
}
