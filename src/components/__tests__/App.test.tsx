import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { useDriveStore } from '../../store/useDriveStore';
import { clearAllCache } from '../../lib/cache';

describe('TeleCloud PWA UI', () => {
  beforeEach(async () => {
    await useDriveStore.getState().logout();
    useDriveStore.getState().setOnline(true);
    useDriveStore.getState().setLocale('tr');
    await clearAllCache();
  });

  it('renders friendly setup + Demo Mode when env credentials are unset and opens Turkish workspace (Review Focus #5)', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText(/Bulut Diskine Giriş Yap/i)).toBeInTheDocument();
    const demoBtn = screen.getByRole('button', { name: /Demo Moduyla Hemen Dene/i });
    await user.click(demoBtn);

    await waitFor(() => {
      expect(screen.getAllByText('Dosyalarım').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('Yıldızlılar').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kasa').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Çöp Kutusu').length).toBeGreaterThan(0);
    expect(screen.getByText('Belgelerim')).toBeInTheDocument();
  });

  it('creates a new folder, switches language to English, and shows Vault setup gate', async () => {
    const user = userEvent.setup();
    await useDriveStore.getState().loginDemo();
    render(<App />);

    // Create new folder
    await user.click(screen.getByRole('button', { name: /Yeni Klasör/i }));
    const input = screen.getByPlaceholderText(/Klasör adı/i);
    await user.type(input, 'Müzikler');
    await user.click(screen.getByRole('button', { name: /^Oluştur$/i }));

    await waitFor(() => {
      expect(screen.getByText('Müzikler')).toBeInTheDocument();
    });

    // Open Vault section -> should show Vault setup gate
    await user.click(screen.getAllByRole('button', { name: /Kasa/i })[0]);
    expect(screen.getByText(/Şifreli Kasa/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kasayı Oluştur ve Aç/i })).toBeInTheDocument();

    // Switch language to English via Settings
    await user.click(screen.getAllByRole('button', { name: /Ayarlar/i })[0]);
    await user.click(screen.getByRole('button', { name: /English/i }));
    await waitFor(() => {
      expect(screen.getAllByText('My Files').length).toBeGreaterThan(0);
    });
  });
});
