import { describe, it, expect, beforeEach } from 'vitest';
import { useDriveStore } from '../useDriveStore';
import { clearAllCache, loadCachedIndex } from '../../lib/cache';

describe('useDriveStore', () => {
  beforeEach(async () => {
    await useDriveStore.getState().logout();
    useDriveStore.getState().setOnline(true);
    await clearAllCache();
  });

  it('logs into Demo Mode, manages folder/file lifecycle, and syncs to cache', async () => {
    await useDriveStore.getState().loginDemo();
    expect(useDriveStore.getState().authStep).toBe('authenticated');
    expect(useDriveStore.getState().mode).toBe('demo');
    expect(useDriveStore.getState().index.items.length).toBeGreaterThan(0);

    const folderId = await useDriveStore.getState().createFolder('Projeler');
    expect(useDriveStore.getState().index.items.some((i) => i.id === folderId && i.name === 'Projeler')).toBe(true);

    await useDriveStore.getState().renameItem(folderId, 'Projeler 2027');
    expect(useDriveStore.getState().index.items.find((i) => i.id === folderId)?.name).toBe('Projeler 2027');

    await useDriveStore.getState().toggleStar(folderId);
    expect(useDriveStore.getState().index.items.find((i) => i.id === folderId)?.starred).toBe(true);

    await useDriveStore.getState().trashItem(folderId);
    expect(useDriveStore.getState().index.items.find((i) => i.id === folderId)?.trashedAt).not.toBeNull();

    await useDriveStore.getState().restoreItem(folderId);
    expect(useDriveStore.getState().index.items.find((i) => i.id === folderId)?.trashedAt).toBeNull();

    await useDriveStore.getState().permanentlyDeleteItem(folderId);
    expect(useDriveStore.getState().index.items.find((i) => i.id === folderId)).toBeUndefined();

    const cached = await loadCachedIndex('demo');
    expect(cached).not.toBeNull();
  });

  it('sets up, locks, rejects wrong password, and unlocks Vault session', async () => {
    await useDriveStore.getState().loginDemo();
    await useDriveStore.getState().setupVault('gizli123', 1000);
    expect(useDriveStore.getState().vaultKey).not.toBeNull();
    expect(useDriveStore.getState().index.vaultConfig?.enabled).toBe(true);

    useDriveStore.getState().lockVault();
    expect(useDriveStore.getState().vaultKey).toBeNull();

    await expect(useDriveStore.getState().unlockVaultSession('yanlis')).rejects.toThrow();
    await useDriveStore.getState().unlockVaultSession('gizli123');
    expect(useDriveStore.getState().vaultKey).not.toBeNull();
  });

  it('blocks write mutations cleanly when offline while allowing reads (Review Focus #5)', async () => {
    await useDriveStore.getState().loginDemo();
    const initialCount = useDriveStore.getState().index.items.length;

    useDriveStore.getState().setOnline(false);
    expect(useDriveStore.getState().index.items.length).toBe(initialCount);

    await expect(useDriveStore.getState().createFolder('OfflineFolder')).rejects.toThrow(/Çevrimdışı|offline/i);
    expect(useDriveStore.getState().index.items.length).toBe(initialCount);
  });

  it('clears cache and vaultKey on logout', async () => {
    await useDriveStore.getState().loginDemo();
    await useDriveStore.getState().setupVault('gizli123', 1000);

    await useDriveStore.getState().logout();
    expect(useDriveStore.getState().authStep).toBe('idle');
    expect(useDriveStore.getState().vaultKey).toBeNull();
    expect(await loadCachedIndex()).toBeNull();
  });
});
