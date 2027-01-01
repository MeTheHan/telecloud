import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ExecCommandFn } from './mountManager';
import type { WatchFolderConfig } from './watchSync';

const RUN_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE_NAME = 'TeleCloud';

export interface DesktopPrefs {
  autoMount: boolean;
  preferredDriveLetter: string;
  watchFolders?: WatchFolderConfig[];
}

const DEFAULT_PREFS: DesktopPrefs = {
  autoMount: false,
  preferredDriveLetter: 'T',
  watchFolders: [],
};

function defaultExec(
  cmd: string,
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      const exitCode =
        err && typeof (err as NodeJS.ErrnoException & { code?: number }).code === 'number'
          ? Number((err as NodeJS.ErrnoException & { code?: number }).code)
          : err
            ? 1
            : 0;
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode });
    });
  });
}

export function resolveTeleCloudExePath(): string {
  const fromEnv = String(process.env.TELECLOUD_APP_EXE ?? '').trim();
  if (fromEnv) return fromEnv;
  const localAppData = process.env.LOCALAPPDATA ?? os.tmpdir();
  return path.join(localAppData, 'TeleCloud', 'telecloud-desktop.exe');
}

export async function loadDesktopPrefs(prefsFile: string): Promise<DesktopPrefs> {
  try {
    const raw = await fs.readFile(prefsFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopPrefs>;
    const letter =
      typeof parsed.preferredDriveLetter === 'string' &&
      /^[A-Z]$/i.test(parsed.preferredDriveLetter.trim())
        ? parsed.preferredDriveLetter.trim().toUpperCase()
        : DEFAULT_PREFS.preferredDriveLetter;
    const watchFolders = Array.isArray(parsed.watchFolders)
      ? parsed.watchFolders.filter(
          (w): w is WatchFolderConfig =>
            Boolean(w) &&
            typeof w.id === 'string' &&
            typeof w.localPath === 'string' &&
            typeof w.remoteFolderName === 'string',
        )
      : [];
    return {
      autoMount: Boolean(parsed.autoMount),
      preferredDriveLetter: letter,
      watchFolders,
    };
  } catch {
    return { ...DEFAULT_PREFS, watchFolders: [] };
  }
}

export async function saveDesktopPrefs(prefsFile: string, prefs: DesktopPrefs): Promise<void> {
  const normalized: DesktopPrefs = {
    autoMount: Boolean(prefs.autoMount),
    preferredDriveLetter: /^[A-Z]$/i.test(prefs.preferredDriveLetter.trim())
      ? prefs.preferredDriveLetter.trim().toUpperCase()
      : 'T',
    watchFolders: Array.isArray(prefs.watchFolders) ? prefs.watchFolders : [],
  };
  await fs.mkdir(path.dirname(prefsFile), { recursive: true });
  const tmpFile = `${prefsFile}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  await fs.rename(tmpFile, prefsFile);
}

export async function getWindowsAutostartEnabled(
  platform: string = process.platform,
  execFn: ExecCommandFn = defaultExec,
): Promise<boolean> {
  if (platform !== 'win32') return false;
  const res = await execFn('reg', ['query', RUN_REG_KEY, '/v', RUN_VALUE_NAME]);
  return res.exitCode === 0 && res.stdout.toLowerCase().includes(RUN_VALUE_NAME.toLowerCase());
}

export async function setWindowsAutostartEnabled(
  enabled: boolean,
  appExePath: string = resolveTeleCloudExePath(),
  platform: string = process.platform,
  execFn: ExecCommandFn = defaultExec,
): Promise<boolean> {
  if (platform !== 'win32') return false;
  if (enabled) {
    const quoted = `"${appExePath.replaceAll('"', '')}"`;
    const res = await execFn('reg', [
      'add',
      RUN_REG_KEY,
      '/v',
      RUN_VALUE_NAME,
      '/t',
      'REG_SZ',
      '/d',
      quoted,
      '/f',
    ]);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || 'Failed to enable Windows autostart');
    }
    return true;
  } else {
    await execFn('reg', ['delete', RUN_REG_KEY, '/v', RUN_VALUE_NAME, '/f']);
    return false;
  }
}
