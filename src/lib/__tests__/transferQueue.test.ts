import { describe, it, expect } from 'vitest';
import {
  CHUNK_SIZE_BYTES,
  MAX_CONCURRENT_TRANSFERS,
  TransferQueue,
} from '../transferQueue';
import { detectDownloadStrategy } from '../downloadHelper';
import { MockTelegramTransport } from '../telegram/mockTransport';
import { FloodWaitError } from '../telegram/errors';
import { createVaultConfig } from '../crypto';
import type { DriveItem, TransferJob } from '../../types/drive';

describe('TransferQueue & downloadHelper', () => {
  it('exposes spec constants', () => {
    expect(CHUNK_SIZE_BYTES).toBe(1_900 * 1024 * 1024);
    expect(MAX_CONCURRENT_TRANSFERS).toBe(3);
  });

  it('caps concurrent transfers at 3', async () => {
    let active = 0;
    let peak = 0;
    const transport = new MockTelegramTransport({
      seedDemoFiles: false,
      delayMs: 25,
      beforeUpload: async () => {
        active++;
        if (active > peak) peak = active;
        await new Promise((r) => setTimeout(r, 25));
        active--;
      },
    });
    await transport.connect();

    const completed: DriveItem[] = [];
    const queue = new TransferQueue(transport, {
      onUploadComplete: (item) => {
        completed.push(item);
      },
    });

    for (let i = 0; i < 5; i++) {
      queue.enqueueUpload({
        file: new Blob([new Uint8Array(64).fill(i)]),
        name: `file-${i}.bin`,
        mimeType: 'application/octet-stream',
        parentId: 'root',
        isVault: false,
      });
    }

    await queue.whenIdle();
    expect(completed).toHaveLength(5);
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('splits uploads into chunks and reassembles exact bytes on download', async () => {
    const transport = new MockTelegramTransport({ seedDemoFiles: false });
    await transport.connect();

    const raw = new Uint8Array(10_000);
    for (let i = 0; i < raw.length; i++) raw[i] = i & 0xff;

    let uploadedItem: DriveItem | null = null;
    let downloadedBytes: Uint8Array | null = null;

    const queue = new TransferQueue(transport, {
      onUploadComplete: (item) => {
        uploadedItem = item;
      },
      onDownloadComplete: (_item, bytes) => {
        downloadedBytes = bytes;
      },
    });

    queue.enqueueUpload({
      file: new Blob([raw]),
      name: 'big.bin',
      mimeType: 'application/octet-stream',
      parentId: 'root',
      isVault: false,
      chunkSizeBytes: 4096,
    });
    await queue.whenIdle();

    expect(uploadedItem).not.toBeNull();
    expect(uploadedItem!.chunks).toHaveLength(3);

    queue.enqueueDownload({ item: uploadedItem! });
    await queue.whenIdle();
    expect(downloadedBytes).toEqual(raw);
  });

  it('encrypts Vault uploads with TCV1 + opaque caption and decrypts on download', async () => {
    const transport = new MockTelegramTransport({ seedDemoFiles: false });
    await transport.connect();
    const { masterKey } = await createVaultConfig('vault-test', 1000);

    const secret = new TextEncoder().encode('Cok gizli belge icerigi');
    let uploadedItem: DriveItem | null = null;
    let downloadedBytes: Uint8Array | null = null;

    const queue = new TransferQueue(transport, {
      onUploadComplete: (item) => {
        uploadedItem = item;
      },
      onDownloadComplete: (_item, bytes) => {
        downloadedBytes = bytes;
      },
    });

    queue.enqueueUpload({
      file: new Blob([secret]),
      name: 'pasaport.pdf',
      mimeType: 'application/pdf',
      parentId: 'root',
      isVault: true,
      vaultKey: masterKey,
    });
    await queue.whenIdle();

    const msgs = await transport.listChannelMessages();
    expect(msgs[0].caption).not.toContain('pasaport');
    expect(uploadedItem!.isVault).toBe(true);
    expect(uploadedItem!.encryptedMeta).not.toBeNull();

    queue.enqueueDownload({ item: uploadedItem!, vaultKey: masterKey, resolvedName: 'pasaport.pdf' });
    await queue.whenIdle();
    expect(Array.from(downloadedBytes!)).toEqual(Array.from(secret));
  });

  it('pauses on FLOOD_WAIT and automatically retries to completion (Review Focus #4)', async () => {
    let failedOnce = false;
    const transport = new MockTelegramTransport({
      seedDemoFiles: false,
      beforeUpload: () => {
        if (!failedOnce) {
          failedOnce = true;
          throw new FloodWaitError(1);
        }
      },
    });
    await transport.connect();

    const seenStatuses = new Set<TransferJob['status']>();
    const queue = new TransferQueue(transport, {
      floodWaitScaleMs: 20, // speed up 1s wait to 20ms in test
    });
    queue.subscribe((jobs) => {
      for (const j of jobs) seenStatuses.add(j.status);
    });

    queue.enqueueUpload({
      file: new Blob(['hello']),
      name: 'retry.txt',
      mimeType: 'text/plain',
      parentId: 'root',
      isVault: false,
    });
    await queue.whenIdle();

    expect(seenStatuses.has('flood_wait')).toBe(true);
    expect(seenStatuses.has('completed')).toBe(true);
  });

  it('detects browser download strategy accurately', () => {
    expect(detectDownloadStrategy('Mozilla/5.0 Chrome/130', true)).toBe('file-picker');
    expect(detectDownloadStrategy('Mozilla/5.0 Firefox/130', false)).toBe('sw-stream');
    expect(
      detectDownloadStrategy('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', false),
    ).toBe('blob-warn');
  });
});
