import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllCache, loadThumbnail } from '../cache';
import type { DriveItem } from '../../types/drive';
import {
  MAX_THUMBNAIL_SOURCE_BYTES,
  clearAllThumbnails,
  clearVaultThumbnails,
  getOrLoadThumbnail,
  isThumbnailableImage,
  thumbnailCacheKey,
} from '../thumbnails';

function makeImageItem(overrides: Partial<DriveItem> = {}): DriveItem {
  return {
    id: 'img-1',
    type: 'file',
    name: 'cover.svg',
    parentId: 'root',
    size: 256,
    mimeType: 'image/svg+xml',
    createdAt: 1000,
    updatedAt: 2000,
    trashedAt: null,
    starred: false,
    isVault: false,
    encryptedMeta: null,
    chunks: [{ messageId: 1, size: 256, partIndex: 0 }],
    ...overrides,
  };
}

describe('Thumbnail Pipeline', () => {
  beforeEach(async () => {
    clearAllThumbnails();
    await clearAllCache();
    vi.restoreAllMocks();
  });

  it('caches non-Vault image in memory and IndexedDB without re-fetching', async () => {
    const item = makeImageItem();
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const fetchBytes = vi.fn().mockResolvedValue(svgBytes);

    const url1 = await getOrLoadThumbnail({ item, mime: 'image/svg+xml', fetchBytes });
    expect(url1).toMatch(/^blob:/);
    expect(fetchBytes).toHaveBeenCalledTimes(1);

    // Persisted in IndexedDB for non-Vault item
    const stored = await loadThumbnail(thumbnailCacheKey(item));
    expect(stored).not.toBeNull();

    // Second call hits RAM cache
    const url2 = await getOrLoadThumbnail({ item, mime: 'image/svg+xml', fetchBytes });
    expect(url2).toBe(url1);
    expect(fetchBytes).toHaveBeenCalledTimes(1);
  });

  it('keeps Vault thumbnails strictly in RAM (never IDB) and revokes them on clearVaultThumbnails', async () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    const normalItem = makeImageItem({ id: 'normal-1', isVault: false });
    const vaultItem = makeImageItem({ id: 'vault-1', isVault: true });
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const fetchBytes = vi.fn().mockResolvedValue(svgBytes);

    const normalUrl = await getOrLoadThumbnail({
      item: normalItem,
      mime: 'image/svg+xml',
      fetchBytes,
    });
    const vaultUrl = await getOrLoadThumbnail({
      item: vaultItem,
      mime: 'image/svg+xml',
      fetchBytes,
    });

    expect(vaultUrl).toMatch(/^blob:/);
    // Security invariant: Vault thumbnail MUST NOT be stored in IndexedDB
    expect(await loadThumbnail(thumbnailCacheKey(vaultItem))).toBeNull();

    clearVaultThumbnails();
    expect(revokeSpy).toHaveBeenCalledWith(vaultUrl);
    expect(revokeSpy).not.toHaveBeenCalledWith(normalUrl);

    // Normal item remains cached in memory; vault item requires re-fetch
    await getOrLoadThumbnail({ item: normalItem, mime: 'image/svg+xml', fetchBytes });
    expect(fetchBytes).toHaveBeenCalledTimes(2);
    await getOrLoadThumbnail({ item: vaultItem, mime: 'image/svg+xml', fetchBytes });
    expect(fetchBytes).toHaveBeenCalledTimes(3);
  });

  it('skips non-image MIME types and oversized images', async () => {
    expect(isThumbnailableImage('application/pdf', 1024)).toBe(false);
    expect(isThumbnailableImage('image/png', MAX_THUMBNAIL_SOURCE_BYTES + 1)).toBe(false);
    expect(isThumbnailableImage('image/jpeg', 2048)).toBe(true);

    const fetchBytes = vi.fn();
    const pdfItem = makeImageItem({ id: 'doc-1', mimeType: 'application/pdf', name: 'doc.pdf' });
    const hugeImg = makeImageItem({
      id: 'huge-1',
      mimeType: 'image/png',
      size: MAX_THUMBNAIL_SOURCE_BYTES + 100,
    });

    expect(await getOrLoadThumbnail({ item: pdfItem, mime: 'application/pdf', fetchBytes })).toBeNull();
    expect(await getOrLoadThumbnail({ item: hugeImg, mime: 'image/png', fetchBytes })).toBeNull();
    expect(fetchBytes).not.toHaveBeenCalled();
  });
});
