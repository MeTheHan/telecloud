import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCustomApiCredentialsOnly,
  saveCustomApiCredentials,
  useDriveStore,
} from '../useDriveStore';
import type { DriveItem } from '../../types/drive';

describe('Faz 3 Store Extensions', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
  });

  it('manages sorting direction toggle and clears selection on navigation', () => {
    const store = useDriveStore.getState();
    store.setSort('size', 'desc');
    expect(useDriveStore.getState().sortBy).toBe('size');
    expect(useDriveStore.getState().sortDir).toBe('desc');

    // Calling setSort on same field without explicit dir toggles direction
    useDriveStore.getState().setSort('size');
    expect(useDriveStore.getState().sortDir).toBe('asc');

    const ids = useDriveStore.getState().index.items.map((i) => i.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);

    useDriveStore.getState().toggleSelectItem(ids[0]);
    expect(useDriveStore.getState().selectedIds).toEqual([ids[0]]);

    useDriveStore.getState().selectRange(ids, ids[ids.length - 1]);
    expect(useDriveStore.getState().selectedIds).toEqual(ids);

    // Navigating section clears selection
    useDriveStore.getState().setSection('recent');
    expect(useDriveStore.getState().selectedIds).toEqual([]);

    useDriveStore.getState().selectAll(ids);
    expect(useDriveStore.getState().selectedIds).toEqual(ids);
    useDriveStore.getState().setCurrentFolderId('some-folder');
    expect(useDriveStore.getState().selectedIds).toEqual([]);
  });

  it('emptyTrash permanently deletes only visible non-Vault items when Vault is locked', async () => {
    const now = Date.now();
    const normalTrashed: DriveItem = {
      id: 'trash-normal-1',
      type: 'file',
      name: 'old.txt',
      parentId: 'root',
      size: 120,
      mimeType: 'text/plain',
      createdAt: now - 5000,
      updatedAt: now - 5000,
      trashedAt: now - 1000,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [{ messageId: 9001, size: 120, partIndex: 0 }],
    };
    const vaultTrashed: DriveItem = {
      id: 'trash-vault-1',
      type: 'file',
      name: 'vault-secret',
      parentId: 'root',
      size: 256,
      mimeType: 'application/octet-stream',
      createdAt: now - 5000,
      updatedAt: now - 5000,
      trashedAt: now - 1000,
      starred: false,
      isVault: true,
      encryptedMeta: 'encrypted-blob',
      chunks: [{ messageId: 9002, size: 256, partIndex: 0 }],
    };

    const current = useDriveStore.getState().index;
    useDriveStore.setState({
      vaultKey: null,
      index: {
        ...current,
        items: [...current.items, normalTrashed, vaultTrashed],
      },
    });

    const result = await useDriveStore.getState().emptyTrash();
    expect(result).toEqual({ deletedCount: 1, skippedLockedVaultCount: 1 });

    const remainingIds = useDriveStore.getState().index.items.map((i) => i.id);
    expect(remainingIds).not.toContain('trash-normal-1');
    expect(remainingIds).toContain('trash-vault-1');
  });

  it('supports batchStar, batchTrash, and enforces Vault boundary in batchMove', async () => {
    const folderId = await useDriveStore.getState().createFolder('Hedef');
    const files = useDriveStore
      .getState()
      .index.items.filter((i) => i.type === 'file' && !i.isVault && i.trashedAt === null);
    expect(files.length).toBeGreaterThanOrEqual(2);

    const targetIds = files.slice(0, 2).map((f) => f.id);
    await useDriveStore.getState().batchStar(targetIds, true);
    for (const id of targetIds) {
      expect(useDriveStore.getState().index.items.find((i) => i.id === id)?.starred).toBe(true);
    }

    // Add a Vault file and try to batchMove both normal + Vault into normal folder
    const now = Date.now();
    const vaultFile: DriveItem = {
      id: 'vault-boundary-item',
      type: 'file',
      name: 'vault-x',
      parentId: 'root',
      size: 64,
      mimeType: 'application/octet-stream',
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      starred: false,
      isVault: true,
      encryptedMeta: 'enc',
      chunks: [],
    };
    useDriveStore.setState((s) => ({
      index: { ...s.index, items: [...s.index.items, vaultFile] },
    }));

    await useDriveStore.getState().batchMove([targetIds[0], vaultFile.id], folderId);
    expect(useDriveStore.getState().index.items.find((i) => i.id === targetIds[0])?.parentId).toBe(
      folderId,
    );
    // Vault item must remain untouched at 'root'
    expect(useDriveStore.getState().index.items.find((i) => i.id === vaultFile.id)?.parentId).toBe(
      'root',
    );

    useDriveStore.getState().selectAll(targetIds);
    await useDriveStore.getState().batchTrash(targetIds);
    expect(useDriveStore.getState().selectedIds).toEqual([]);
    for (const id of targetIds) {
      expect(useDriveStore.getState().index.items.find((i) => i.id === id)?.trashedAt).not.toBeNull();
    }
  });

  it('getCustomApiCredentialsOnly returns null unless user saved custom credentials', () => {
    expect(getCustomApiCredentialsOnly()).toBeNull();
    saveCustomApiCredentials(123456, 'my-custom-hash');
    expect(getCustomApiCredentialsOnly()).toEqual({ apiId: 123456, apiHash: 'my-custom-hash' });
    saveCustomApiCredentials(0, '');
    expect(getCustomApiCredentialsOnly()).toBeNull();
  });
});
