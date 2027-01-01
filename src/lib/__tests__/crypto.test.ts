import { describe, it, expect } from 'vitest';
import {
  TCV1_MAGIC,
  TCV1_DEFAULT_FRAME_SIZE,
  PBKDF2_ITERATIONS,
  VaultError,
  createVaultConfig,
  unlockVault,
  encryptVaultMetadata,
  decryptVaultMetadata,
  encryptVaultBuffer,
  decryptVaultBuffer,
} from '../crypto';

describe('TCV1 Vault crypto', () => {
  it('exposes spec constants', () => {
    expect(TCV1_MAGIC).toBe('TCV1');
    expect(TCV1_DEFAULT_FRAME_SIZE).toBe(4 * 1024 * 1024);
    expect(PBKDF2_ITERATIONS).toBe(310_000);
  });

  it('creates vault config, unlocks with right password, and rejects wrong password', async () => {
    const { config } = await createVaultConfig('my-secret-pass', 1000);
    expect(config.enabled).toBe(true);
    expect(config.iterations).toBe(1000);

    const unlocked = await unlockVault('my-secret-pass', config);
    expect(unlocked).toBeDefined();

    await expect(unlockVault('wrong-pass', config)).rejects.toMatchObject({
      name: 'VaultError',
      code: 'WRONG_PASSWORD',
    });
  });

  it('encrypts and decrypts vault metadata without leaking plaintext filename', async () => {
    const { masterKey } = await createVaultConfig('meta-pass', 1000);
    const encrypted = await encryptVaultMetadata(masterKey, {
      name: 'gizli-kimlik.pdf',
      mimeType: 'application/pdf',
    });
    expect(encrypted).not.toContain('gizli-kimlik');

    const decrypted = await decryptVaultMetadata(masterKey, encrypted);
    expect(decrypted).toEqual({
      name: 'gizli-kimlik.pdf',
      mimeType: 'application/pdf',
    });
  });

  it('round-trips multi-frame TCV1 buffer and writes TCV1 magic header', async () => {
    const { masterKey } = await createVaultConfig('buffer-pass', 1000);
    const plain = new Uint8Array(200_000);
    for (let i = 0; i < plain.length; i++) {
      plain[i] = (i * 31) & 0xff;
    }

    const cipher = await encryptVaultBuffer(masterKey, plain, 64 * 1024);
    const magic = new TextDecoder().decode(cipher.slice(0, 4));
    expect(magic).toBe('TCV1');

    const decrypted = await decryptVaultBuffer(masterKey, cipher);
    expect(decrypted).toEqual(plain);
  });

  it('rejects tampered frame, truncated payload, and wrong key with VaultError (Review Focus #1)', async () => {
    const { masterKey } = await createVaultConfig('key-one', 1000);
    const { masterKey: otherKey } = await createVaultConfig('key-two', 1000);

    const plain = new Uint8Array(150_000).fill(7);
    const cipher = await encryptVaultBuffer(masterKey, plain, 64 * 1024);

    // Flip a byte in the second frame
    const tampered = new Uint8Array(cipher);
    tampered[tampered.length - 50] ^= 0xff;
    await expect(decryptVaultBuffer(masterKey, tampered)).rejects.toBeInstanceOf(VaultError);
    await expect(decryptVaultBuffer(masterKey, tampered)).rejects.toMatchObject({
      code: 'CORRUPTED_FRAME',
    });

    // Truncated payload
    const truncated = cipher.slice(0, 40);
    await expect(decryptVaultBuffer(masterKey, truncated)).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
    });

    // Wrong key
    await expect(decryptVaultBuffer(otherKey, cipher)).rejects.toMatchObject({
      code: 'CORRUPTED_FRAME',
    });
  });
});
