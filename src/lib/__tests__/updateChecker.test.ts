import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkForAppUpdate,
  dismissUpdateVersion,
  isNewerVersion,
  isUpdateDismissed,
} from '../updateChecker';

describe('In-App Update Checker', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('compares semantic versions accurately', () => {
    expect(isNewerVersion('1.1.0', '1.0.0')).toBe(true);
    expect(isNewerVersion('v1.2.3', '1.2.2')).toBe(true);
    expect(isNewerVersion('v2.0.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('v1.0.9', '1.1.0')).toBe(false);
    expect(isNewerVersion('invalid', '1.1.0')).toBe(false);
  });

  it('returns newer release with direct .exe download URL and respects per-version dismiss', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: 'v1.2.0',
        name: 'TeleCloud v1.2.0',
        html_url: 'https://github.com/MeTheHan/telecloud/releases/tag/v1.2.0',
        assets: [
          {
            name: 'TeleCloud_1.2.0_x64-setup.exe',
            browser_download_url:
              'https://github.com/MeTheHan/telecloud/releases/download/v1.2.0/TeleCloud_1.2.0_x64-setup.exe',
          },
        ],
      }),
    } as Response);

    const update = await checkForAppUpdate('1.1.0', 'windows');
    expect(update).not.toBeNull();
    expect(update?.version).toBe('1.2.0');
    expect(update?.downloadUrl).toContain('TeleCloud_1.2.0_x64-setup.exe');
    expect(update?.releaseUrl).toContain('/releases/tag/v1.2.0');

    dismissUpdateVersion('1.2.0');
    expect(isUpdateDismissed('1.2.0')).toBe(true);
    expect(await checkForAppUpdate('1.1.0', 'windows')).toBeNull();
  });

  it('selects OS-appropriate installer asset (.dmg on macOS, .AppImage on Linux)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: 'v1.2.0',
        name: 'TeleCloud v1.2.0',
        html_url: 'https://github.com/MeTheHan/telecloud/releases/tag/v1.2.0',
        assets: [
          {
            name: 'TeleCloud_1.2.0_x64-setup.exe',
            browser_download_url: 'https://github.com/MeTheHan/telecloud/releases/download/v1.2.0/TeleCloud_1.2.0_x64-setup.exe',
          },
          {
            name: 'TeleCloud_1.2.0_aarch64.dmg',
            browser_download_url: 'https://github.com/MeTheHan/telecloud/releases/download/v1.2.0/TeleCloud_1.2.0_aarch64.dmg',
          },
          {
            name: 'TeleCloud_1.2.0_amd64.AppImage',
            browser_download_url: 'https://github.com/MeTheHan/telecloud/releases/download/v1.2.0/TeleCloud_1.2.0_amd64.AppImage',
          },
        ],
      }),
    } as Response);

    const mac = await checkForAppUpdate('1.1.0', 'macos');
    expect(mac?.downloadUrl).toContain('.dmg');
    expect(mac?.isDirectWindowsExe).toBe(false);

    const linux = await checkForAppUpdate('1.1.0', 'linux');
    expect(linux?.downloadUrl).toContain('.AppImage');
    expect(linux?.isDirectWindowsExe).toBe(false);

    const win = await checkForAppUpdate('1.1.0', 'windows');
    expect(win?.downloadUrl).toContain('.exe');
    expect(win?.isDirectWindowsExe).toBe(true);
  });

  it('returns null when up to date or when GitHub API fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        tag_name: 'v1.1.0',
        html_url: 'https://github.com/MeTheHan/telecloud/releases/tag/v1.1.0',
        assets: [],
      }),
    } as Response);
    expect(await checkForAppUpdate('1.1.0')).toBeNull();

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await checkForAppUpdate('1.1.0')).toBeNull();
  });
});
