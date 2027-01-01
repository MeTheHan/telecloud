import { describe, it, expect } from 'vitest';
import {
  TOMBSTONE_TTL_MS,
  createEmptyIndex,
  upsertItem,
  moveItem,
  trashItem,
  restoreItem,
  permanentlyDeleteItem,
  mergeIndexes,
  serializeCaption,
  parseCaption,
  rebuildIndexFromCaptions,
  getBreadcrumbs,
  searchItems,
} from '../indexSync';
import type { DriveItem } from '../../types/drive';

function makeItem(overrides: Partial<DriveItem> = {}): DriveItem {
  return {
    id: 'item-1',
    type: 'file',
    name: 'belge.pdf',
    parentId: 'root',
    size: 1024,
    mimeType: 'application/pdf',
    createdAt: 1000,
    updatedAt: 1000,
    trashedAt: null,
    starred: false,
    isVault: false,
    encryptedMeta: null,
    chunks: [{ messageId: 101, size: 1024, partIndex: 0 }],
    ...overrides,
  };
}

describe('TeleCloud Index v1 sync engine', () => {
  it('handles folder/file CRUD, trash, restore, permanent delete, and breadcrumbs', () => {
    let idx = createEmptyIndex('dev-1');
    const folderA = makeItem({ id: 'f-a', type: 'folder', name: 'Belgeler', chunks: [], size: 0 });
    const folderB = makeItem({ id: 'f-b', type: 'folder', name: '2027', parentId: 'f-a', chunks: [], size: 0 });
    const file1 = makeItem({ id: 'file-1', name: 'rapor.pdf', parentId: 'f-b' });

    idx = upsertItem(upsertItem(upsertItem(idx, folderA), folderB), file1);
    expect(getBreadcrumbs(idx, 'f-b')).toEqual([
      { id: 'f-a', name: 'Belgeler' },
      { id: 'f-b', name: '2027' },
    ]);
    expect(searchItems(idx, 'rapor')).toHaveLength(1);

    idx = trashItem(idx, 'file-1', 2000);
    expect(idx.items.find((i) => i.id === 'file-1')?.trashedAt).toBe(2000);
    expect(searchItems(idx, 'rapor')).toHaveLength(0);

    idx = restoreItem(idx, 'file-1', 2500);
    expect(idx.items.find((i) => i.id === 'file-1')?.trashedAt).toBeNull();

    const { index: afterDel, removedMessageIds } = permanentlyDeleteItem(idx, 'file-1', 3000);
    expect(removedMessageIds).toEqual([101]);
    expect(afterDel.items.find((i) => i.id === 'file-1')).toBeUndefined();
    expect(afterDel.tombstones).toEqual([{ id: 'file-1', deletedAt: 3000 }]);
  });

  it('prevents circular folder moves (Review Focus #3)', () => {
    let idx = createEmptyIndex('dev-1');
    idx = upsertItem(idx, makeItem({ id: 'f-a', type: 'folder', name: 'A', chunks: [], size: 0 }));
    idx = upsertItem(idx, makeItem({ id: 'f-b', type: 'folder', name: 'B', parentId: 'f-a', chunks: [], size: 0 }));

    expect(() => moveItem(idx, 'f-a', 'f-a')).toThrow(/circular/i);
    expect(() => moveItem(idx, 'f-a', 'f-b')).toThrow(/circular/i);

    const moved = moveItem(idx, 'f-b', 'root', 5000);
    expect(moved.items.find((i) => i.id === 'f-b')?.parentId).toBe('root');
  });

  it('prevents delete resurrection on cross-device merge and prunes 30d tombstones (Review Focus #2)', () => {
    const now = 100 * 24 * 60 * 60 * 1000;
    const itemOld = makeItem({ id: 'x', name: 'old.txt', updatedAt: now - 10_000 });
    const itemKept = makeItem({ id: 'y', name: 'new.txt', updatedAt: now - 5_000 });

    let deviceA = upsertItem(createEmptyIndex('dev-a'), itemOld);
    deviceA = permanentlyDeleteItem(deviceA, 'x', now - 2_000).index;
    deviceA.tombstones.push({ id: 'expired-id', deletedAt: now - TOMBSTONE_TTL_MS - 1000 });

    let deviceB = upsertItem(createEmptyIndex('dev-b'), itemOld);
    deviceB = upsertItem(deviceB, itemKept);

    const merged = mergeIndexes(deviceB, deviceA, now);
    expect(merged.items.find((i) => i.id === 'x')).toBeUndefined();
    expect(merged.items.find((i) => i.id === 'y')?.name).toBe('new.txt');
    expect(merged.tombstones.find((t) => t.id === 'x')).toBeDefined();
    expect(merged.tombstones.find((t) => t.id === 'expired-id')).toBeUndefined();
  });

  it('serializes/parses captions and rebuilds multi-part & vault items from channel messages', () => {
    const normalCap = serializeCaption({
      tc: 1,
      id: 'big-video',
      pid: 'root',
      name: 'film.mp4',
      part: 0,
      total: 2,
      mime: 'video/mp4',
    });
    const vaultCap = serializeCaption({
      tc: 1,
      id: 'secret-1',
      vault: 1,
      part: 0,
      total: 1,
    });
    expect(vaultCap).not.toContain('name');
    expect(parseCaption(normalCap)).toMatchObject({ id: 'big-video', name: 'film.mp4' });
    expect(parseCaption('random text')).toBeNull();

    const rebuilt = rebuildIndexFromCaptions(
      [
        {
          messageId: 202,
          size: 500,
          caption: serializeCaption({ tc: 1, id: 'big-video', pid: 'root', name: 'film.mp4', part: 1, total: 2, mime: 'video/mp4' }),
          date: 2000,
        },
        { messageId: 201, size: 1000, caption: normalCap, date: 1500 },
        { messageId: 203, size: 300, caption: vaultCap, date: 3000 },
      ],
      'web-recover',
    );

    const video = rebuilt.items.find((i) => i.id === 'big-video');
    expect(video?.size).toBe(1500);
    expect(video?.chunks.map((c) => c.messageId)).toEqual([201, 202]);

    const vaultItem = rebuilt.items.find((i) => i.id === 'secret-1');
    expect(vaultItem?.isVault).toBe(true);
    expect(vaultItem?.chunks.map((c) => c.messageId)).toEqual([203]);
  });
});
