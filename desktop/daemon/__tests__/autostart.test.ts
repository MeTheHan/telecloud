// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  getWindowsAutostartEnabled,
  loadDesktopPrefs,
  saveDesktopPrefs,
  setWindowsAutostartEnabled,
} from '../autostart';
import { TeleCloudDaemon } from '../server';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';

describe('Windows Autostart & Auto-Mount T: Preferences', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-autostart-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('persists desktop prefs atomically and toggles HKCU Run registry key', async () => {
    const prefsFile = path.join(tmpDir, 'desktop-prefs.json');
    expect(await loadDesktopPrefs(prefsFile)).toEqual({
      autoMount: false,
      preferredDriveLetter: 'T',
      watchFolders: [],
    });

    await saveDesktopPrefs(prefsFile, { autoMount: true, preferredDriveLetter: 'Z' });
    expect(await loadDesktopPrefs(prefsFile)).toEqual({
      autoMount: true,
      preferredDriveLetter: 'Z',
      watchFolders: [],
    });

    let regExists = false;
    const calls: string[][] = [];
    const execMock = async (cmd: string, args: string[]) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'add') {
        regExists = true;
        return { stdout: 'The operation completed successfully.', stderr: '', exitCode: 0 };
      }
      if (args[0] === 'delete') {
        regExists = false;
        return { stdout: 'The operation completed successfully.', stderr: '', exitCode: 0 };
      }
      if (args[0] === 'query') {
        return regExists
          ? { stdout: '    TeleCloud    REG_SZ    "C:\\TeleCloud\\telecloud-desktop.exe"', stderr: '', exitCode: 0 }
          : { stdout: '', stderr: 'ERROR: unable to find key', exitCode: 1 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    };

    expect(await getWindowsAutostartEnabled('win32', execMock)).toBe(false);
    expect(
      await setWindowsAutostartEnabled(true, 'C:\\TeleCloud\\telecloud-desktop.exe', 'win32', execMock),
    ).toBe(true);
    expect(await getWindowsAutostartEnabled('win32', execMock)).toBe(true);
    expect(
      await setWindowsAutostartEnabled(false, 'C:\\TeleCloud\\telecloud-desktop.exe', 'win32', execMock),
    ).toBe(false);
    expect(await getWindowsAutostartEnabled('win32', execMock)).toBe(false);
    expect(calls.some((c) => c[0] === 'reg' && c[1] === 'add')).toBe(true);
    expect(calls.some((c) => c[0] === 'reg' && c[1] === 'delete')).toBe(true);
  });

  it('POST /_telecloud/prefs updates prefs and daemon auto-mounts on next startup when enabled', async () => {
    const prefsFile = path.join(tmpDir, 'desktop-prefs.json');
    const mountedLetters: string[] = [];
    const execMock = async (cmd: string, args: string[]) => {
      if (cmd === 'net' && args[0] === 'use' && args[1]?.endsWith(':')) {
        if (args.includes('/delete')) return { stdout: '', stderr: '', exitCode: 0 };
        mountedLetters.push(args[1]);
        return { stdout: 'The command completed successfully.', stderr: '', exitCode: 0 };
      }
      if (cmd === 'sc') return { stdout: 'STATE : 4 RUNNING', stderr: '', exitCode: 0 };
      if (cmd === 'reg' && args[0] === 'query') return { stdout: '', stderr: '', exitCode: 1 };
      return { stdout: '', stderr: '', exitCode: 0 };
    };

    const daemon1 = new TeleCloudDaemon({
      port: 0,
      cacheDir: path.join(tmpDir, 'cache'),
      prefsFile,
      platform: 'win32',
      execCommand: execMock,
      transport: new MockTelegramTransport({ seedDemoFiles: true }),
      syncIntervalMs: 60_000,
    });
    const info1 = await daemon1.start();
    try {
      const res = await fetch(`${info1.baseUrl}/_telecloud/prefs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TeleCloud-Token': info1.token },
        body: JSON.stringify({ autoMount: true, preferredDriveLetter: 'T' }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { autoMount: boolean; preferredDriveLetter: string };
      expect(body.autoMount).toBe(true);
      expect(body.preferredDriveLetter).toBe('T');
    } finally {
      await daemon1.stop();
    }

    // Second start with persisted autoMount: true should auto-mount T:
    const daemon2 = new TeleCloudDaemon({
      port: 0,
      cacheDir: path.join(tmpDir, 'cache'),
      prefsFile,
      platform: 'win32',
      execCommand: execMock,
      transport: new MockTelegramTransport({ seedDemoFiles: true }),
      syncIntervalMs: 60_000,
    });
    await daemon2.start();
    try {
      expect(mountedLetters).toContain('T:');
    } finally {
      await daemon2.stop();
    }
  });
});
