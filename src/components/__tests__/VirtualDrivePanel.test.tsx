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

    render(<VirtualDrivePanel />);

    await waitFor(() => {
      expect(screen.getByText(/Sanal Disk/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText(/50 MB/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /Diskini Bağla/i }));
    expect(mountSpy).toHaveBeenCalledWith('T');

    await user.click(screen.getByRole('button', { name: '2 GB' }));
    expect(limitSpy).toHaveBeenCalledWith(2 * 1024 * 1024 * 1024);

    await user.click(screen.getByRole('button', { name: /Önbelleği Temizle/i }));
    expect(clearSpy).toHaveBeenCalled();
  });
});
