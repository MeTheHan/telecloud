import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDriveStore } from '../../store/useDriveStore';
import { FileBrowser } from '../FileBrowser';
import { MediaGalleryView } from '../MediaGalleryView';
import { RecentView } from '../RecentView';
import type { DriveItem } from '../../types/drive';

describe('Faz 3 File Views: FileBrowser, MediaGalleryView, RecentView', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
    useDriveStore.getState().setLocale('tr');
  });

  it('FileBrowser renders clean cards with overflow menu trigger and sortable list view', () => {
    render(<FileBrowser />);
    // Overflow button exists on cards instead of 5 inline action buttons
    const moreButtons = screen.getAllByRole('button', { name: 'Diğer İşlemler' });
    expect(moreButtons.length).toBeGreaterThan(0);

    // Switch to List View via the real toggle button -> sortable table headers appear
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(screen.getByRole('button', { name: /Boyut/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Değiştirilme/i })).toBeInTheDocument();
  });

  it('Trash view shows honest retention copy and empties non-Vault trash on confirmation', async () => {
    const file = useDriveStore
      .getState()
      .index.items.find((i) => i.type === 'file' && !i.isVault)!;
    await useDriveStore.getState().trashItem(file.id);
    useDriveStore.getState().setSection('trash');

    render(<FileBrowser />);

    // Must show honest banner and NEVER falsely promise automatic 30-day purge
    expect(screen.getByText(/kalıcı olarak silene veya Çöpü Boşalt/i)).toBeInTheDocument();
    expect(screen.queryByText(/30 gün içinde kalıcı silinir/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Çöpü Boşalt' }));
    expect(screen.getByText('Çöp kutusu boşaltılsın mı?')).toBeInTheDocument();

    // Confirm deletion
    const confirmButtons = screen.getAllByRole('button', { name: 'Çöpü Boşalt' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(useDriveStore.getState().index.items.find((i) => i.id === file.id)).toBeUndefined();
    });
  });

  it('MediaGalleryView shows images & videos, excludes text files, and filters by Photos/Videos', async () => {
    const now = Date.now();
    const videoItem: DriveItem = {
      id: 'demo-vid-1',
      type: 'file',
      name: 'tatil.mp4',
      parentId: 'root',
      size: 5_000_000,
      mimeType: 'video/mp4',
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [{ messageId: 777, size: 5_000_000, partIndex: 0 }],
    };
    useDriveStore.setState((s) => ({
      index: { ...s.index, items: [...s.index.items, videoItem] },
    }));

    render(<MediaGalleryView />);

    expect(screen.getByText('TeleCloud-Kapak.svg')).toBeInTheDocument();
    expect(screen.getByText('tatil.mp4')).toBeInTheDocument();
    expect(screen.queryByText('Hosgeldiniz.txt')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fotoğraflar' }));
    expect(screen.getByText('TeleCloud-Kapak.svg')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('tatil.mp4')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Videolar' }));
    await waitFor(() => {
      expect(screen.getByText('tatil.mp4')).toBeInTheDocument();
      expect(screen.queryByText('TeleCloud-Kapak.svg')).not.toBeInTheDocument();
    });
  });

  it('RecentView groups non-Vault files chronologically under date buckets', () => {
    render(<RecentView />);
    expect(screen.getByText('Son Kullanılanlar')).toBeInTheDocument();
    expect(screen.getByText('Bugün')).toBeInTheDocument();
    expect(screen.getByText('Hosgeldiniz.txt')).toBeInTheDocument();
    expect(screen.getByText('TeleCloud-Kapak.svg')).toBeInTheDocument();
  });

  it('FileBrowser supports keyboard ArrowRight + Enter to open folder and drag-to-folder drop', async () => {
    render(<FileBrowser />);
    // ArrowRight focuses first item (sorted: Belgelerim folder), Enter enters that folder
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'Enter' });

    await waitFor(() => {
      expect(useDriveStore.getState().currentFolderId).not.toBe('root');
    });

    // Return to root via breadcrumb button and test dropping Hosgeldiniz.txt onto Belgelerim folder
    fireEvent.click(screen.getByRole('button', { name: 'Ana Klasör' }));
    const txt = useDriveStore.getState().index.items.find((i) => i.name === 'Hosgeldiniz.txt')!;
    const folder = useDriveStore.getState().index.items.find((i) => i.name === 'Belgelerim')!;
    const folderLabel = await screen.findByText('Belgelerim');
    const folderCard = folderLabel.closest('[draggable="true"]')!;

    fireEvent.drop(folderCard, {
      dataTransfer: {
        types: ['application/x-telecloud-item'],
        getData: (type: string) => (type === 'application/x-telecloud-item' ? txt.id : ''),
      },
    });

    await waitFor(() => {
      expect(useDriveStore.getState().index.items.find((i) => i.id === txt.id)?.parentId).toBe(
        folder.id,
      );
    });
  });
});
