export const APP_VERSION = '1.2.0';

const LATEST_RELEASE_API = 'https://api.github.com/repos/MeTheHan/telecloud/releases/latest';
const DISMISSED_VERSION_KEY = 'telecloud:dismissedUpdateVersion';

export type DetectedOS = 'windows' | 'macos' | 'linux';

export interface AppUpdateInfo {
  version: string;
  title: string;
  releaseUrl: string;
  downloadUrl: string;
  isDirectWindowsExe: boolean;
}

export function detectPlatformOS(userAgent?: string): DetectedOS {
  const ua = (userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')).toLowerCase();
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux') && !ua.includes('android')) return 'linux';
  return 'windows';
}

export async function invokeDesktopUpdate(downloadUrl: string): Promise<void> {
  const tauri = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (!tauri?.invoke) {
    throw new Error('Tauri invoke bridge unavailable');
  }
  await tauri.invoke('install_desktop_update', { downloadUrl });
}

function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(cleaned);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function isUpdateDismissed(version: string): boolean {
  try {
    return localStorage.getItem(DISMISSED_VERSION_KEY) === version;
  } catch {
    return false;
  }
}

export function dismissUpdateVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export async function checkForAppUpdate(
  currentVersion: string = APP_VERSION,
  platformOverride?: DetectedOS,
): Promise<AppUpdateInfo | null> {
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GitHubReleasePayload;
    const tag = String(data.tag_name ?? '').trim();
    if (!tag || !isNewerVersion(tag, currentVersion)) return null;

    const cleanVersion = tag.replace(/^v/i, '');
    if (isUpdateDismissed(cleanVersion)) return null;

    const releaseUrl =
      data.html_url || `https://github.com/MeTheHan/telecloud/releases/tag/${tag}`;
    const assets = data.assets ?? [];
    const os = platformOverride ?? detectPlatformOS();

    const findExt = (ext: string) =>
      assets.find(
        (a) =>
          typeof a.name === 'string' &&
          a.name.toLowerCase().endsWith(ext) &&
          typeof a.browser_download_url === 'string',
      );

    let matchedAsset: GitHubReleaseAsset | undefined;
    if (os === 'macos') {
      matchedAsset = findExt('.dmg');
    } else if (os === 'linux') {
      matchedAsset = findExt('.appimage') ?? findExt('.deb');
    } else {
      matchedAsset = findExt('.exe');
    }

    const isDirectWindowsExe = Boolean(
      os === 'windows' && matchedAsset?.browser_download_url?.toLowerCase().endsWith('.exe'),
    );

    return {
      version: cleanVersion,
      title: data.name || `TeleCloud v${cleanVersion}`,
      releaseUrl,
      downloadUrl: matchedAsset?.browser_download_url ?? releaseUrl,
      isDirectWindowsExe,
    };
  } catch {
    return null;
  }
}
