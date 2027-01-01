import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDriveStore } from '../../store/useDriveStore';
import { ContextMenu } from '../ContextMenu';
import { BulkActionBar } from '../BulkActionBar';
import { FileDetailsDrawer } from '../FileDetailsDrawer';
import { MediaPreviewModal } from '../MediaPreviewModal';

describe('Faz 3 Overlays: ContextMenu, BulkActionBar, FileDetailsDrawer, MediaPreviewModal', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
    useDriveStore.getState().setLocale('tr');
  });

  it('ContextMenu renders actions and opens FileDetailsDrawer on details click', () => {
    const file = useDriveStore.getState().index.items.find((i) => i.type === 'file')!;
    const onClose = vi.fn();

    render(
      <ContextMenu
        item={file}
        position={{ x: 200, y: 200 }}
        onClose={onClose}
        onRename={vi.fn()}
        onMove={vi.fn()}
        onOpenFolder={vi.fn()}
      />,
    );

    expect(screen.getByText('Önizle')).toBeInTheDocument();
    expect(screen.getByText('İndir')).toBeInTheDocument();
    expect(screen.getByText('Detaylar & Bilgi')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Detaylar & Bilgi'));
    expect(useDriveStore.getState().detailsItemId).toBe(file.id);
    expect(onClose).toHaveBeenCalled();
  });

  it('BulkActionBar shows selected count and trashes selected items', async () => {
    const files = useDriveStore
      .getState()
      .index.items.filter((i) => i.type === 'file' && i.trashedAt === null);
    const ids = files.slice(0, 2).map((f) => f.id);
    useDriveStore.getState().selectAll(ids);

    render(<BulkActionBar items={files} onRequestBatchMove={vi.fn()} />);

    expect(screen.getByText('2 öğe seçildi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Çöpe Taşı' }));

    await waitFor(() => {
      expect(useDriveStore.getState().selectedIds).toEqual([]);
      for (const id of ids) {
        expect(useDriveStore.getState().index.items.find((i) => i.id === id)?.trashedAt).not.toBeNull();
      }
    });
  });

  it('FileDetailsDrawer displays metadata, chunk count, and privacy badge', () => {
    const file = useDriveStore.getState().index.items.find((i) => i.type === 'file')!;
    useDriveStore.getState().setDetailsItemId(file.id);

    render(<FileDetailsDrawer onRename={vi.fn()} onMove={vi.fn()} />);

    expect(screen.getByText('Dosya Detayları')).toBeInTheDocument();
    expect(screen.getByText(file.name)).toBeInTheDocument();
    expect(screen.getByText('Özel Telegram Kanalı')).toBeInTheDocument();
  });

  it('MediaPreviewModal supports keyboard ArrowRight navigation and text copy', async () => {
    useDriveStore.getState().setSection('recent');
    const files = useDriveStore
      .getState()
      .index.items.filter((i) => i.type === 'file' && !i.isVault && i.trashedAt === null);
    const txtFile = files.find((f) => f.mimeType.startsWith('text/'))!;
    expect(txtFile).toBeDefined();

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    useDriveStore.getState().setPreviewItemId(txtFile.id);
    render(<MediaPreviewModal />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Metni Kopyala/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Metni Kopyala/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalled();
    });

    // ArrowRight moves to another previewable sibling file
    const beforeId = useDriveStore.getState().previewItemId;
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(useDriveStore.getState().previewItemId).not.toBe(beforeId);
  });
});
