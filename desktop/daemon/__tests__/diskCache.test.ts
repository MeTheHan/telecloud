// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { LocalDiskCache } from '../diskCache';

describe('LocalDiskCache', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-cache-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('evicts oldest-accessed clean entries first when exceeding maxBytes', async () => {
    const cache = new LocalDiskCache(tmpDir, 250);
    await cache.init();

    await cache.putBuffer('a', new Uint8Array(100).fill(1), 'clean');
    await new Promise((r) => setTimeout(r, 15));
    await cache.putBuffer('b', new Uint8Array(100).fill(2), 'clean');
    await new Promise((r) => setTimeout(r, 15));

    // Touch 'a' so 'b' becomes least-recently used
    expect(cache.getPath('a')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 15));

    await cache.putBuffer('c', new Uint8Array(100).fill(3), 'clean');

    expect(await cache.readBuffer('b')).toBeNull();
    expect(await cache.readBuffer('a')).not.toBeNull();
    expect(await cache.readBuffer('c')).not.toBeNull();
    expect(cache.getStats().usedBytes).toBeLessThanOrEqual(250);
  });

  it('never evicts dirty or uploading entries even when over maxBytes, and supports temporary oversize (Review Focus #1)', async () => {
    const cache = new LocalDiskCache(tmpDir, 150);
    await cache.init();

    await cache.putBuffer('dirty-1', new Uint8Array(120).fill(9), 'dirty');
    await cache.putBuffer('uploading-1', new Uint8Array(120).fill(8), 'uploading');
    await cache.putBuffer('oversize-clean', new Uint8Array(200).fill(7), 'clean', { pinnedActive: true });

    // All three survive while dirty/uploading/pinnedActive
    expect(await cache.readBuffer('dirty-1')).not.toBeNull();
    expect(await cache.readBuffer('uploading-1')).not.toBeNull();
    expect(await cache.readBuffer('oversize-clean')).not.toBeNull();
    expect(cache.getStats().dirtyCount).toBe(2);

    // Once unpinned, oversize clean file is evicted immediately on evictIfNeeded()
    cache.setPinned('oversize-clean', false);
    const evicted = await cache.evictIfNeeded();
    expect(evicted).toContain('oversize-clean');
    expect(await cache.readBuffer('dirty-1')).not.toBeNull();
    expect(await cache.readBuffer('uploading-1')).not.toBeNull();

    // clearClean never removes dirty/uploading files
    await cache.putBuffer('clean-small', new Uint8Array(40).fill(1), 'clean');
    const cleared = await cache.clearClean();
    expect(cleared).toBe(1);
    expect(await cache.readBuffer('dirty-1')).not.toBeNull();
  });
});
