import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveCachedIndex,
  loadCachedIndex,
  saveThumbnail,
  loadThumbnail,
  saveSession,
  loadSession,
  clearAllCache,
} from '../cache';
import { createEmptyIndex } from '../indexSync';

describe('IndexedDB cache', () => {
  beforeEach(async () => {
    await clearAllCache();
  });

  it('persists and clears index, thumbnails, and session string', async () => {
    const idx = createEmptyIndex('dev-cache');
    await saveCachedIndex(idx);
    expect(await loadCachedIndex()).toEqual(idx);

    const thumb = new Blob(['fake-webp'], { type: 'image/webp' });
    await saveThumbnail('item-1', thumb);
    const loadedThumb = await loadThumbnail('item-1');
    expect(loadedThumb).not.toBeNull();
    expect(loadedThumb?.size).toBe(thumb.size);

    await saveSession('session-token-123');
    expect(await loadSession()).toBe('session-token-123');

    await clearAllCache();
    expect(await loadCachedIndex()).toBeNull();
    expect(await loadThumbnail('item-1')).toBeNull();
    expect(await loadSession()).toBeNull();
  });
});
