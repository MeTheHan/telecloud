import type { TelegramUser } from '../types/drive';

export interface DesktopMountStatus {
  mounted: boolean;
  driveLetter: string | null;
  webdavUrl: string;
  platform: string;
  webClientRunning: boolean | null;
  fileSizeLimitBytes: number | null;
  availableDriveLetters: string[];
  raiseLimitCommand: string;
}

export interface DesktopCacheStats {
  usedBytes: number;
  maxBytes: number;
  entryCount: number;
  dirtyCount: number;
}

export interface DesktopWatchFolderStatus {
  id: string;
  localPath: string;
  remoteFolderName: string;
  enabled: boolean;
  syncedCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
}

export interface DesktopDaemonStatus {
  authenticated: boolean;
  hasApiCredentials?: boolean;
  mode: 'telegram' | 'demo' | null;
  user: TelegramUser | null;
  online: boolean;
  syncing: boolean;
  lastSyncedAt: number | null;
  vaultUnlocked: boolean;
  mountVault: boolean;
  autostart?: boolean;
  autoMount?: boolean;
  preferredDriveLetter?: string;
  watchFolders?: DesktopWatchFolderStatus[];
  token?: string;
  mount: DesktopMountStatus;
  cache: DesktopCacheStats;
}

export const DAEMON_BASE = 'http://127.0.0.1:47821';
let cachedDaemonToken: string | null = null;

export function getCachedDaemonToken(): string | null {
  return cachedDaemonToken;
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getDaemonStreamUrl(itemId: string): string | null {
  if (!cachedDaemonToken) return null;
  return `${DAEMON_BASE}/_telecloud/stream/${encodeURIComponent(itemId)}?token=${encodeURIComponent(cachedDaemonToken)}`;
}

async function daemonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const tokenHeaders: Record<string, string> = cachedDaemonToken
    ? { 'X-TeleCloud-Token': cachedDaemonToken }
    : {};
  const res = await fetch(`${DAEMON_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...tokenHeaders,
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Daemon error ${res.status}`);
  }
  return data as T;
}

export async function fetchDaemonStatus(): Promise<DesktopDaemonStatus | null> {
  try {
    const status = await daemonFetch<DesktopDaemonStatus>('/_telecloud/status');
    if (status.token) cachedDaemonToken = status.token;
    return status;
  } catch {
    return null;
  }
}

export async function mountVirtualDrive(driveLetter?: string): Promise<DesktopMountStatus> {
  return daemonFetch<DesktopMountStatus>('/_telecloud/mount', {
    method: 'POST',
    body: JSON.stringify({ driveLetter }),
  });
}

export async function unmountVirtualDrive(): Promise<DesktopMountStatus> {
  return daemonFetch<DesktopMountStatus>('/_telecloud/unmount', {
    method: 'POST',
  });
}

export async function updateDaemonPrefs(prefs: {
  autostart?: boolean;
  autoMount?: boolean;
  preferredDriveLetter?: string;
}): Promise<{ autostart: boolean; autoMount: boolean; preferredDriveLetter: string }> {
  return daemonFetch('/_telecloud/prefs', {
    method: 'POST',
    body: JSON.stringify(prefs),
  });
}

export async function setDaemonCacheLimit(maxBytes: number): Promise<DesktopCacheStats> {
  return daemonFetch<DesktopCacheStats>('/_telecloud/cache/limit', {
    method: 'POST',
    body: JSON.stringify({ maxBytes }),
  });
}

export async function clearDaemonCache(): Promise<{ cleared: number; cache: DesktopCacheStats }> {
  return daemonFetch<{ cleared: number; cache: DesktopCacheStats }>('/_telecloud/cache/clear', {
    method: 'POST',
  });
}

export async function toggleDaemonVaultMount(
  enabled: boolean,
  password?: string,
): Promise<{ vaultUnlocked: boolean; mountVault: boolean }> {
  return daemonFetch<{ vaultUnlocked: boolean; mountVault: boolean }>('/_telecloud/vault/mount', {
    method: 'POST',
    body: JSON.stringify({ enabled, password }),
  });
}

export async function triggerDaemonSync(): Promise<{ lastSyncedAt: number | null; itemCount: number }> {
  return daemonFetch<{ lastSyncedAt: number | null; itemCount: number }>('/_telecloud/sync', {
    method: 'POST',
  });
}

export async function startDaemonPhoneAuth(phoneNumber: string): Promise<{ step: string }> {
  return daemonFetch<{ step: string }>('/_telecloud/auth/phone', {
    method: 'POST',
    body: JSON.stringify({ phoneNumber }),
  });
}

export async function submitDaemonPhoneCode(
  code: string,
): Promise<{ step: 'authenticated' | 'password_required'; mode?: string; user?: TelegramUser }> {
  return daemonFetch('/_telecloud/auth/code', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function submitDaemonPassword(
  password: string,
): Promise<{ step: 'authenticated'; mode?: string; user?: TelegramUser }> {
  return daemonFetch('/_telecloud/auth/password', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutDaemonTelegram(): Promise<{ authenticated: boolean }> {
  return daemonFetch('/_telecloud/auth/logout', {
    method: 'POST',
  });
}

export async function migrateSessionToDaemon(
  session: string,
): Promise<{ authenticated: boolean; mode: 'telegram' | 'demo'; user: TelegramUser }> {
  return daemonFetch('/_telecloud/auth/session', {
    method: 'POST',
    body: JSON.stringify({ session }),
  });
}

export async function startDaemonQrAuth(): Promise<{
  status: 'waiting' | 'password_required' | 'authenticated' | 'error';
  qrUrl: string | null;
  error: string | null;
}> {
  return daemonFetch('/_telecloud/auth/qr/start', {
    method: 'POST',
  });
}

export async function pollDaemonQrStatus(): Promise<{
  status: 'idle' | 'waiting' | 'password_required' | 'authenticated' | 'error';
  qrUrl: string | null;
  error: string | null;
  user: TelegramUser | null;
}> {
  return daemonFetch('/_telecloud/auth/qr/status');
}

export async function waitForDesktopDaemon(timeoutMs = 4000): Promise<DesktopDaemonStatus | null> {
  if (!isTauriDesktop()) return null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await fetchDaemonStatus();
    if (status) return status;
    await new Promise((r) => setTimeout(r, 250));
  }
  return await fetchDaemonStatus();
}

export async function manageWatchFolder(payload: {
  action: 'add' | 'remove' | 'toggle';
  id?: string;
  localPath?: string;
  remoteFolderName?: string;
  enabled?: boolean;
}): Promise<{ watchFolders: DesktopWatchFolderStatus[] }> {
  return daemonFetch('/_telecloud/watch', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
