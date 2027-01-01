import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VirtualDrivePanel } from '../VirtualDrivePanel';
import * as daemonClient from '../../lib/daemonClient';
import { useDriveStore } from '../../store/useDriveStore';

const baseStatus: daemonClient.DesktopDaemonStatus = {
  authenticated: true,
  mode: 'demo',
  user: { id: 'demo', firstName: 'Metehan' },
  online: true,
  syncing: false,
  lastSyncedAt: Date.now(),
  vaultUnlocked: false,
  mountVault: false,
  mount: {
    mounted: false,
    driveLetter: null,
    webdavUrl: 'http://127.0.0.1:47821/dav',
    platform: 'win32',
    webClientRunning: true,
    fileSizeLimitBytes: 50_000_000,
    availableDriveLetters: ['T', 'Z', 'Y'],
    raiseLimitCommand:
      'Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters" -Name "FileSizeLimitInBytes" -Value 0xffffffff; Restart-Service WebClient',
  },
  cache: {
    usedBytes: 120 * 1024 * 1024,
    maxBytes: 1024 * 1024 * 1024,
    entryCount: 4,
    dirtyCount: 0,
  },
};

describe('VirtualDrivePanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useDriveStore.getState().setLocale('tr');
  });

  it('shows 50 MB Windows WebClient notice, mounts T: drive, updates cache limit, and clears cache', async () => {
    const user = userEvent.setup();
    vi.spyOn(daemonClient, 'fetchDaemonStatus').mockResolvedValue(baseStatus);
    const mountSpy = vi.spyOn(daemonClient, 'mountVirtualDrive').mockResolvedValue({
      ...baseStatus.mount,
      mounted: true,
      driveLetter: 'T',
    });
    const limitSpy = vi.spyOn(daemonClient, 'setDaemonCacheLimit').mockResolvedValue({
      ...baseStatus.cache,
      maxBytes: 2 * 1024 * 1024 * 1024,
    });
    const clearSpy = vi.spyOn(daemonClient, 'clearDaemonCache').mockResolvedValue({
      cleared: 4,
      cache: { ...baseStatus.cache, usedBytes: 0, entryCount: 0 },
    });

    const prefsSpy = vi.spyOn(daemonClient, 'updateDaemonPrefs').mockResolvedValue({
      autostart: true,
      autoMount: false,
      preferredDriveLetter: 'T',
    });

    render(<VirtualDrivePanel />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Sanal Disk/i })).toBeInTheDocument();
    });
    expect(screen.getAllByText(/50 MB/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /Diskini Bağla/i }));
    expect(mountSpy).toHaveBeenCalledWith('T');

    await user.click(screen.getByRole('button', { name: '2 GB' }));
    expect(limitSpy).toHaveBeenCalledWith(2 * 1024 * 1024 * 1024);

    await user.click(screen.getByRole('button', { name: /Önbelleği Temizle/i }));
    expect(clearSpy).toHaveBeenCalled();

    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(2);
    await user.click(switches[0]);
    expect(prefsSpy).toHaveBeenCalledWith({ autostart: true, preferredDriveLetter: 'T' });
  });

  it('in Tauri desktop mode, hides npm dev command while daemon boots and auto-connects', async () => {
    vi.spyOn(daemonClient, 'isTauriDesktop').mockReturnValue(true);
    const fetchSpy = vi
      .spyOn(daemonClient, 'fetchDaemonStatus')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(baseStatus);

    render(<VirtualDrivePanel />);

    // Must show friendly starting state and NEVER show npm run drive:daemon inside .exe
    expect(screen.getByText(/Sanal Disk servisi başlatılıyor/i)).toBeInTheDocument();
    expect(screen.queryByText(/npm run drive:daemon/i)).not.toBeInTheDocument();

    // Auto-retries and renders live panel once daemon finishes booting
    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /Diskini Bağla/i })).toBeInTheDocument();
      },
      { timeout: 2500 },
    );
    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
