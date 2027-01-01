import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDriveStore } from '../../store/useDriveStore';
import { NoteEditorModal } from '../NoteEditorModal';
import { DuplicatesModal } from '../DuplicatesModal';
import { SharePackageModal } from '../SharePackageModal';
import type { DriveItem } from '../../types/drive';

describe('v1.2.0 UI Modals: NoteEditor, Duplicates, SharePackage', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
    useDriveStore.getState().setLocale('tr');
  });

  it('NoteEditorModal creates and saves a new markdown note', async () => {
    const onClose = vi.fn();
    render(
      <NoteEditorModal
        target={{ initialName: 'proje.md', initialContent: '' }}
        onClose={onClose}
      />,
    );

    const textarea = screen.getByPlaceholderText(/Notlarını buraya yaz/i);
    fireEvent.change(textarea, { target: { value: '# Plan\n- Madde 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(useDriveStore.getState().index.items.some((i) => i.name === 'proje.md')).toBe(true);
  });

  it('DuplicatesModal detects duplicate copies and trashes extras in one click', async () => {
    const existing = useDriveStore
      .getState()
      .index.items.find((i) => i.name === 'Hosgeldiniz.txt')!;
    const dup: DriveItem = {
      ...existing,
      id: 'dup-welcome-old',
      updatedAt: existing.updatedAt - 10_000,
    };
    useDriveStore.setState((s) => ({
      index: { ...s.index, items: [...s.index.items, dup] },
    }));

    const onClose = vi.fn();
    render(<DuplicatesModal open={true} onClose={onClose} />);

    expect(screen.getByText(/1 fazla kopya/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Fazla Kopyaları Çöpe Taşı/i }));

    await waitFor(() => {
      expect(
        useDriveStore.getState().index.items.find((i) => i.id === 'dup-welcome-old')?.trashedAt,
      ).not.toBeNull();
    });
  });

  it('SharePackageModal generates strong passphrase in export mode', () => {
    const file = useDriveStore.getState().index.items.find((i) => i.type === 'file')!;
    render(
      <SharePackageModal
        state={{ mode: 'export', itemId: file.id, itemName: file.name }}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Güçlü Parola Üret/i }));
    const input = screen.getByPlaceholderText(/En az 4 karakterli parola/i) as HTMLInputElement;
    expect(input.value.length).toBeGreaterThanOrEqual(12);
  });
});
