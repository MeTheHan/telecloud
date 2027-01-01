import { describe, it, expect, beforeEach } from 'vitest';
import { useDriveStore } from '../useDriveStore';
import { clearAllCache, loadCachedIndex, saveCachedIndex, saveSession } from '../../lib/cache';
import { moveItem, createEmptyIndex, upsertItem, trashItem, searchItems, rebuildIndexFromCaptions, serializeCaption } from '../../lib/indexSync';
import type { DriveItem } from '../../types/drive';

describe('Review fixes — security, sync, and edge cases', () => {
  beforeEach(async () => {
    await useDriveStore.getState().logout();
    useDriveStore.getState().setOnline(true);
    await clearAllCache();
  });

  it('encrypts Vault folder creation and Vault rename without leaking plaintext names (Critical #1 & #2)', async () => {
    await useDriveStore.getState().loginDemo();
    await useDriveStore.getState().setupVault('gizli-sifre', 1000);
    useDriveStore.getState().setSection('vault');

    const folderId = await useDriveStore.getState().createFolder('Banka Evrakları');
    const created = useDriveStore.getState().index.items.find((i) => i.id === folderId)!;
    expect(created.isVault).toBe(true);
    expect(created.name).not.toContain('Banka');
    expect(created.encryptedMeta).not.toBeNull();
    expect(useDriveStore.getState().vaultMetaMap[folderId]?.name).toBe('Banka Evrakları');

    await useDriveStore.getState().renameItem(folderId, 'Vergi Dosyaları');
    const renamed = useDriveStore.getState().index.items.find((i) => i.id === folderId)!;
    expect(renamed.name).not.toContain('Vergi');
    expect(useDriveStore.getState().vaultMetaMap[folderId]?.name).toBe('Vergi Dosyaları');
  });

  it('isolates Demo Mode cache from Telegram cache namespace (Critical #3)', async () => {
    await useDriveStore.getState().loginDemo();
    expect(await loadCachedIndex('demo')).not.toBeNull();
    expect(await loadCachedIndex('telegram')).toBeNull();
  });

  it('preserves existing folders, vault metadata, and tombstones during rebuildIndexFromChannel (Critical #4)', async () => {
    await useDriveStore.getState().loginDemo();
    await useDriveStore.getState().setupVault('gizli-sifre', 1000);
    const folderId = await useDriveStore.getState().createFolder('Saklanacak');
    await useDriveStore.getState().permanentlyDeleteItem('demo-welcome-txt');
    const tombstoneCountBefore = useDriveStore.getState().index.tombstones.length;
    expect(tombstoneCountBefore).toBeGreaterThan(0);

    await useDriveStore.getState().rebuildIndexFromChannel();
    const after = useDriveStore.getState().index;
    expect(after.items.some((i) => i.id === folderId)).toBe(true);
    expect(after.tombstones.length).toBeGreaterThanOrEqual(tombstoneCountBefore);
    expect(after.vaultConfig?.enabled).toBe(true);
  });

  it('synthesizes missing parent folders and deduplicates chunks in rebuildIndexFromCaptions (Critical #4)', () => {
    const cap = serializeCaption({
      tc: 1,
      id: 'f1',
      pid: 'missing-folder',
      name: 'note.txt',
      part: 0,
      total: 1,
      mime: 'text/plain',
    });
    const rebuilt = rebuildIndexFromCaptions(
      [
        { messageId: 10, size: 50, caption: cap, date: 1000 },
        { messageId: 10, size: 50, caption: cap, date: 1000 },
      ],
      'dev-1',
    );
    expect(rebuilt.items.find((i) => i.id === 'f1')?.chunks).toHaveLength(1);
    expect(rebuilt.items.find((i) => i.id === 'missing-folder')?.type).toBe('folder');
  });

  it('validates moveItem target existence, trashed state, and Vault boundary (Important #10)', () => {
    let idx = createEmptyIndex('dev-1');
    const normalFolder: DriveItem = {
      id: 'nf',
      type: 'folder',
      name: 'Normal',
      parentId: 'root',
      size: 0,
      mimeType: 'inode/directory',
      createdAt: 1,
      updatedAt: 1,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [],
    };
    const vaultFolder: DriveItem = { ...normalFolder, id: 'vf', name: 'vault-vf', isVault: true };
    const file: DriveItem = { ...normalFolder, id: 'file1', type: 'file', name: 'a.txt' };
    idx = upsertItem(upsertItem(upsertItem(idx, normalFolder), vaultFolder), file);

    expect(() => moveItem(idx, 'file1', 'non-existent')).toThrow();
    expect(() => moveItem(idx, 'file1', 'vf')).toThrow(/vault/i);

    const trashedIdx = trashItem(idx, 'nf', 2000);
    expect(() => moveItem(trashedIdx, 'file1', 'nf')).toThrow();
  });

  it('cascades trash to folder children so they do not appear in search (Important #11)', () => {
    let idx = createEmptyIndex('dev-1');
    const folder: DriveItem = {
      id: 'f1',
      type: 'folder',
      name: 'GizliKlasor',
      parentId: 'root',
      size: 0,
      mimeType: 'inode/directory',
      createdAt: 1,
      updatedAt: 1,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [],
    };
    const child: DriveItem = { ...folder, id: 'c1', type: 'file', name: 'icindeki.txt', parentId: 'f1' };
    idx = upsertItem(upsertItem(idx, folder), child);

    const trashed = trashItem(idx, 'f1', 5000);
    expect(searchItems(trashed, 'icindeki')).toHaveLength(0);
  });

  it('restores cached Telegram index read-only when offline on reload', async () => {
    const idx = upsertItem(createEmptyIndex('dev-off'), {
      id: 'cached-1',
      type: 'file',
      name: 'offline-not.txt',
      parentId: 'root',
      size: 120,
      mimeType: 'text/plain',
      createdAt: 1,
      updatedAt: 1,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [],
    });
    await saveSession('saved-telegram-session');
    await saveCachedIndex(idx, 'telegram');

    useDriveStore.getState().setOnline(false);
    await useDriveStore.getState().restoreSession();

    expect(useDriveStore.getState().authStep).toBe('authenticated');
    expect(useDriveStore.getState().index.items.some((i) => i.name === 'offline-not.txt')).toBe(true);
  });
});
