export const APP_VERSION = '1.1.0';

const LATEST_RELEASE_API = 'https://api.github.com/repos/MeTheHan/telecloud/releases/latest';
const DISMISSED_VERSION_KEY = 'telecloud:dismissedUpdateVersion';

export interface AppUpdateInfo {
  version: string;
  title: string;
  releaseUrl: string;
  downloadUrl: string;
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
    const exeAsset = data.assets?.find(
      (a) =>
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.exe') &&
        typeof a.browser_download_url === 'string',
    );

    return {
      version: cleanVersion,
      title: data.name || `TeleCloud v${cleanVersion}`,
      releaseUrl,
      downloadUrl: exeAsset?.browser_download_url ?? releaseUrl,
    };
  } catch {
    return null;
  }
}
