import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDriveStore } from '../../store/useDriveStore';
import { DriveLayout } from '../DriveLayout';

describe('Faz 3 Navigation, Storage Breakdown, Web Virtual Drive Bridge & Command Palette', () => {
  const originalLocation = window.location;

  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
    useDriveStore.getState().setLocale('tr');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('sidebar displays all 7 modules and Storage Breakdown widget', () => {
    render(<DriveLayout />);

    expect(screen.getAllByText('Dosyalarım').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Son Kullanılanlar').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Medya Galerisi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Yıldızlılar').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kasa').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Çöp Kutusu').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sanal Disk (T:)').length).toBeGreaterThan(0);
    expect(screen.getByText('Depolama Analizi')).toBeInTheDocument();
  });

  it('CommandPalette opens on Ctrl+K, filters files and actions, and closes on Escape', async () => {
    render(<DriveLayout />);

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByPlaceholderText('Dosya, klasör veya komut ara...');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Hosgeldiniz' } });
    expect(screen.getAllByText('Hosgeldiniz.txt').length).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(
        screen.queryByPlaceholderText('Dosya, klasör veya komut ara...'),
      ).not.toBeInTheDocument();
    });
  });

  it('skips localhost daemon probe on live HTTPS origin and shows Web Virtual Drive bridge without dead retry', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'telecloud-sigma.vercel.app', protocol: 'https:' },
    });

    render(<DriveLayout />);

    // Must NEVER probe http://127.0.0.1:47821 on public HTTPS web
    const daemonCalls = fetchSpy.mock.calls.filter((c) =>
      String(c[0]).includes('127.0.0.1:47821'),
    );
    expect(daemonCalls).toHaveLength(0);

    // Click Virtual Drive (T:) tab -> shows sleek Web bridge with GitHub Releases CTA and NO dead local retry button
    fireEvent.click(screen.getAllByRole('button', { name: /Sanal Disk \(T:\)/i })[0]);
    expect(
      await screen.findByText('Bilgisayarında Gerçek TeleCloud (T:) Diski'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /GitHub Releases/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tekrar Kontrol Et/i })).not.toBeInTheDocument();
  });
});
