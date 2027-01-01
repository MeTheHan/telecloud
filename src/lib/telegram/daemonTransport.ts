import type {
  ChannelMessageMeta,
  TeleCloudIndex,
  TelegramTransport,
  TelegramUser,
} from '../../types/drive';
import {
  DAEMON_BASE,
  fetchDaemonStatus,
  getCachedDaemonToken,
  pollDaemonQrStatus,
  startDaemonPhoneAuth,
  startDaemonQrAuth,
  submitDaemonPassword,
  submitDaemonPhoneCode,
} from '../daemonClient';

/**
 * TelegramTransport implementation used inside the Tauri Desktop app.
 * Routes all Telegram auth, index, and file operations through the single
 * embedded local Node daemon so the UI and Virtual Drive (T:) share ONE
 * Telegram connection and session without ever triggering AUTH_KEY_DUPLICATED.
 */
export class DaemonBridgeTransport implements TelegramTransport {
  readonly mode: 'telegram' | 'demo' = 'telegram';

  private cachedUser: TelegramUser | null = null;
  private qrAborted = false;

  constructor(initialUser?: TelegramUser | null) {
    this.cachedUser = initialUser ?? null;
  }

  private async ensureToken(): Promise<string> {
    const existing = getCachedDaemonToken();
    if (existing) return existing;
    const status = await fetchDaemonStatus();
    const token = status?.token ?? getCachedDaemonToken();
    if (!token) throw new Error('TeleCloud desktop daemon is unreachable');
    return token;
  }

  async connect(): Promise<boolean> {
    const status = await fetchDaemonStatus();
    if (status?.user) this.cachedUser = status.user;
    return Boolean(status?.authenticated && status.mode === 'telegram');
  }

  async startPhoneAuth(phoneNumber: string): Promise<void> {
    await this.ensureToken();
    await startDaemonPhoneAuth(phoneNumber);
  }

  async submitPhoneCode(code: string): Promise<'authenticated' | 'password_required'> {
    await this.ensureToken();
    const res = await submitDaemonPhoneCode(code);
    if (res.user) this.cachedUser = res.user;
    return res.step;
  }

  async submitPassword(password: string): Promise<void> {
    await this.ensureToken();
    const res = await submitDaemonPassword(password);
    if (res.user) this.cachedUser = res.user;
  }

  async startQrAuth(
    onQrUrl: (url: string) => void,
    requestPassword?: () => Promise<string>,
  ): Promise<void> {
    this.qrAborted = false;
    await this.ensureToken();
    let lastUrl: string | null = null;
    const started = await startDaemonQrAuth();
    if (started.qrUrl) {
      lastUrl = started.qrUrl;
      onQrUrl(started.qrUrl);
    }
    if (started.status === 'error') {
      throw new Error(started.error ?? 'QR login failed');
    }

    let passwordPrompted = false;
    while (!this.qrAborted) {
      const poll = await pollDaemonQrStatus();
      if (poll.qrUrl && poll.qrUrl !== lastUrl) {
        lastUrl = poll.qrUrl;
        onQrUrl(poll.qrUrl);
      }
      if (poll.status === 'authenticated') {
        if (poll.user) this.cachedUser = poll.user;
        return;
      }
      if (poll.status === 'idle') {
        throw new Error('QR login session expired or was reset');
      }
      if (poll.status === 'error') {
        throw new Error(poll.error ?? 'QR login failed');
      }
      if (poll.status === 'password_required' && !passwordPrompted) {
        passwordPrompted = true;
        if (!requestPassword) {
          throw new Error('2FA password required');
        }
        const pwd = await requestPassword();
        const res = await submitDaemonPassword(pwd);
        if (res.user) this.cachedUser = res.user;
        return;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  getSessionString(): string {
    // Daemon exclusively owns session.txt; never duplicate session into WebView IndexedDB.
    return '';
  }

  async getCurrentUser(): Promise<TelegramUser> {
    if (this.cachedUser) return this.cachedUser;
    const status = await fetchDaemonStatus();
    if (status?.user) {
      this.cachedUser = status.user;
      return status.user;
    }
    return { id: 'daemon', firstName: 'Telegram' };
  }

  async ensureStorageChannel(): Promise<string> {
    // Daemon already ensures storage channel during initializeTransport()
    return 'daemon-channel';
  }

  async loadPinnedIndex(): Promise<TeleCloudIndex | null> {
    const token = await this.ensureToken();
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/index?refresh=1`, {
      headers: { 'X-TeleCloud-Token': token },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { index?: TeleCloudIndex; user?: TelegramUser | null };
    if (data.user) this.cachedUser = data.user;
    return data.index ?? null;
  }

  async savePinnedIndex(index: TeleCloudIndex): Promise<void> {
    const token = await this.ensureToken();
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/index/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TeleCloud-Token': token,
      },
      body: JSON.stringify({ index }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error ?? `Failed to save index (${res.status})`);
    }
  }

  async uploadFile(opts: {
    data: Uint8Array;
    filename: string;
    caption: string;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<{ messageId: number; size: number }> {
    const token = await this.ensureToken();
    opts.onProgress?.(0, opts.data.byteLength);
    const copy = new Uint8Array(opts.data.byteLength);
    copy.set(opts.data);
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-TeleCloud-Token': token,
        'X-Filename': encodeURIComponent(opts.filename),
        'X-Caption': encodeURIComponent(opts.caption),
      },
      body: copy.buffer,
      signal: opts.signal,
    });
    const payload = (await res.json()) as { messageId?: number; size?: number; error?: string };
    if (!res.ok || !payload.messageId) {
      throw new Error(payload.error ?? `Bridge upload failed (${res.status})`);
    }
    opts.onProgress?.(opts.data.byteLength, opts.data.byteLength);
    return { messageId: payload.messageId, size: payload.size ?? opts.data.byteLength };
  }

  async downloadFile(opts: {
    messageId: number;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<Uint8Array> {
    const token = await this.ensureToken();
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/download/${opts.messageId}`, {
      headers: { 'X-TeleCloud-Token': token },
      signal: opts.signal,
    });
    if (!res.ok) {
      throw new Error(`Bridge download failed (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    opts.onProgress?.(bytes.byteLength, bytes.byteLength);
    return bytes;
  }

  async listChannelMessages(): Promise<ChannelMessageMeta[]> {
    const token = await this.ensureToken();
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/messages`, {
      headers: { 'X-TeleCloud-Token': token },
    });
    if (!res.ok) {
      throw new Error(`Bridge list messages failed (${res.status})`);
    }
    const data = (await res.json()) as { messages?: ChannelMessageMeta[] };
    return data.messages ?? [];
  }

  async deleteMessages(messageIds: number[]): Promise<void> {
    if (messageIds.length === 0) return;
    const token = await this.ensureToken();
    const res = await fetch(`${DAEMON_BASE}/_telecloud/bridge/delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TeleCloud-Token': token,
      },
      body: JSON.stringify({ messageIds }),
    });
    if (!res.ok) {
      throw new Error(`Bridge delete failed (${res.status})`);
    }
  }

  async disconnect(): Promise<void> {
    this.qrAborted = true;
    // Keep daemon session alive across page reloads; explicit logout calls logoutDaemonTelegram()
  }
}
