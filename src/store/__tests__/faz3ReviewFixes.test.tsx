import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDriveStore } from '../useDriveStore';
import {
  clearAllThumbnails,
  clearVaultThumbnails,
  getOrLoadThumbnail,
} from '../../lib/thumbnails';
import { MediaPreviewModal } from '../../components/MediaPreviewModal';
import { FileDetailsDrawer } from '../../components/FileDetailsDrawer';
import type { DriveItem } from '../../types/drive';

describe('Faz 3 Review Regression Fixes (Critical #1 + Important #2-#7)', () => {
  beforeEach(async () => {
    clearAllThumbnails();
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
    useDriveStore.getState().setLocale('tr');
  });

  it('Critical #1: in-flight Vault thumbnail does NOT enter RAM cache if clearVaultThumbnails runs mid-fetch', async () => {
    const vaultItem: DriveItem = {
      id: 'vault-race-img',
      type: 'file',
      name: 'secret.svg',
      parentId: 'root',
      size: 64,
      mimeType: 'image/svg+xml',
      createdAt: 1000,
      updatedAt: 2000,
      trashedAt: null,
      starred: false,
      isVault: true,
      encryptedMeta: 'enc',
      chunks: [{ messageId: 11, size: 64, partIndex: 0 }],
    };

    let resolveFetch!: (bytes: Uint8Array) => void;
    const fetchBytes = vi.fn(
      () =>
        new Promise<Uint8Array>((res) => {
          resolveFetch = res;
        }),
    );

    const pending = getOrLoadThumbnail({
      item: vaultItem,
      mime: 'image/svg+xml',
      fetchBytes,
    });

    // Yield one microtask so acquireSlot resolves and fetchBytes is actively in flight
    await Promise.resolve();

    // User locks Vault while download is still in flight
    clearVaultThumbnails();

    // Download completes afterwards
    resolveFetch(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
    const result = await pending;
    expect(result).toBeNull();

    // A subsequent call after re-unlock must re-fetch (proving nothing leaked into RAM cache)
    const fetchBytes2 = vi
      .fn()
      .mockResolvedValue(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
    const urlAfter = await getOrLoadThumbnail({
      item: vaultItem,
      mime: 'image/svg+xml',
      fetchBytes: fetchBytes2,
    });
    expect(urlAfter).toMatch(/^blob:/);
    expect(fetchBytes2).toHaveBeenCalledTimes(1);
  });

  it('Important #2: lockVault clears Vault previewItemId, detailsItemId, and selectedIds, and overlays guard !vaultKey', async () => {
    await useDriveStore.getState().setupVault('secret123', 1000);
    const now = Date.now();
    const vaultFile: DriveItem = {
      id: 'vault-overlay-1',
      type: 'file',
      name: 'vault-enc',
      parentId: 'root',
      size: 100,
      mimeType: 'text/plain',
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
      previewItemId: vaultFile.id,
      detailsItemId: vaultFile.id,
      selectedIds: [vaultFile.id],
    }));

    useDriveStore.getState().lockVault();
    expect(useDriveStore.getState().previewItemId).toBeNull();
    expect(useDriveStore.getState().detailsItemId).toBeNull();
    expect(useDriveStore.getState().selectedIds).toEqual([]);

    // Even if detailsItemId were somehow forced to a Vault item while locked, drawer must not render it
    useDriveStore.setState({ detailsItemId: vaultFile.id });
    render(<FileDetailsDrawer />);
    expect(screen.queryByText('Dosya Detayları')).not.toBeInTheDocument();
  });

  it('Important #3: MediaPreviewModal clears previous text content when navigating to an unsupported file', async () => {
    const now = Date.now();
    const zipFile: DriveItem = {
      id: 'demo-zip-1',
      type: 'file',
      name: 'arsiv.zip',
      parentId: 'root',
      size: 2048,
      mimeType: 'application/zip',
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [{ messageId: 999, size: 2048, partIndex: 0 }],
    };
    useDriveStore.setState((s) => ({
      index: { ...s.index, items: [...s.index.items, zipFile] },
    }));

    const txtFile = useDriveStore
      .getState()
      .index.items.find((i) => i.mimeType === 'text/plain')!;
    useDriveStore.getState().setPreviewItemId(txtFile.id);

    render(<MediaPreviewModal />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Metni Kopyala/i })).toBeInTheDocument();
    });

    // Navigate to unsupported zip file -> Copy Text button & prior text MUST disappear
    useDriveStore.getState().setPreviewItemId(zipFile.id);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Metni Kopyala/i })).not.toBeInTheDocument();
      expect(screen.getByText(/tarayıcıda doğrudan oynatılamıyor/i)).toBeInTheDocument();
    });
  });

  it('Important #5: setSearchQuery and trashItem prune selectedIds so off-screen items cannot be mutated', async () => {
    const files = useDriveStore
      .getState()
      .index.items.filter((i) => i.type === 'file' && !i.isVault);
    const id = files[0].id;

    useDriveStore.getState().toggleSelectItem(id);
    expect(useDriveStore.getState().selectedIds).toEqual([id]);

    useDriveStore.getState().setSearchQuery('nonexistent');
    expect(useDriveStore.getState().selectedIds).toEqual([]);

    useDriveStore.getState().setSearchQuery('');
    useDriveStore.getState().toggleSelectItem(id);
    await useDriveStore.getState().trashItem(id);
    expect(useDriveStore.getState().selectedIds).not.toContain(id);
  });

  it('Important #7: Escape closes topmost FileDetailsDrawer without also closing MediaPreviewModal underneath', async () => {
    const txtFile = useDriveStore
      .getState()
      .index.items.find((i) => i.mimeType === 'text/plain')!;
    useDriveStore.setState({
      previewItemId: txtFile.id,
      detailsItemId: txtFile.id,
    });

    render(
      <>
        <MediaPreviewModal />
        <FileDetailsDrawer />
      </>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    // First Escape closes FileDetailsDrawer ONLY; MediaPreviewModal remains open
    expect(useDriveStore.getState().detailsItemId).toBeNull();
    expect(useDriveStore.getState().previewItemId).toBe(txtFile.id);
  });
});
