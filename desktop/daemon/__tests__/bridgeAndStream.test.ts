// @vitest-environment node
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DriveItem, TeleCloudIndex, TelegramTransport, TelegramUser } from '../../../src/types/drive';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';
import { TeleCloudDaemon } from '../server';

class FakeLiveTelegramTransport extends MockTelegramTransport implements TelegramTransport {
  override readonly mode = 'telegram' as const;
  private savedSession = 'fake-live-session-string-v12';

  constructor() {
    super({ seedDemoFiles: false });
  }

  override async connect(session?: string): Promise<boolean> {
    if (session && session === 'invalid') return false;
    if (session) this.savedSession = session;
    return true;
  }

  override getSessionString(): string {
    return this.savedSession;
  }

  override async getCurrentUser(): Promise<TelegramUser> {
    return { id: 'u-live-1', firstName: 'Metehan' };
  }

  override async startQrAuth(onQrUrl: (url: string) => void): Promise<void> {
    onQrUrl('tg://login?token=fake-qr-token');
    await new Promise((r) => setTimeout(r, 40));
  }
}

describe('TeleCloudDaemon SSO bridge & RFC 7233 video streaming', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn().catch(() => {});
    }
  });

  async function startTestDaemon() {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tc-bridge-test-'));
    const sessionFile = path.join(tmpDir, 'session.txt');
    const daemon = new TeleCloudDaemon({
      port: 0,
      cacheDir: path.join(tmpDir, 'cache'),
      sessionFile,
      prefsFile: path.join(tmpDir, 'prefs.json'),
      apiCredentials: { apiId: 12345, apiHash: 'test-hash' },
      createTelegramTransport: () => new FakeLiveTelegramTransport(),
      platform: 'linux',
      syncIntervalMs: 600_000,
    });
    const info = await daemon.start();
    cleanups.push(async () => {
      await daemon.stop();
      await fs.rm(tmpDir, { recursive: true, force: true });
    });
    return { daemon, info, sessionFile };
  }

  it('migrates a v1.1 session string into daemon session.txt and serves bridge index/upload/download', async () => {
    const { info, sessionFile } = await startTestDaemon();

    // Initially unauthenticated (no demo fallback)
    const status0 = await (await fetch(`${info.baseUrl}/_telecloud/status`)).json();
    expect(status0.authenticated).toBe(false);

    // Migrate legacy session
    const migRes = await fetch(`${info.baseUrl}/_telecloud/auth/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TeleCloud-Token': info.token,
      },
      body: JSON.stringify({ session: 'legacy-session-abc' }),
    });
    expect(migRes.status).toBe(200);
    const migJson = await migRes.json();
    expect(migJson.authenticated).toBe(true);
    expect(migJson.mode).toBe('telegram');
    expect(migJson.user.firstName).toBe('Metehan');

    const persisted = (await fs.readFile(sessionFile, 'utf8')).trim();
    expect(persisted).toBe('legacy-session-abc');

    // Upload a binary payload through the bridge
    const payload = new TextEncoder().encode('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    const upRes = await fetch(`${info.baseUrl}/_telecloud/bridge/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-TeleCloud-Token': info.token,
        'X-Filename': encodeURIComponent('demo.mp4'),
        'X-Caption': encodeURIComponent('{"tc":1}'),
      },
      body: payload,
    });
    expect(upRes.status).toBe(200);
    const uploaded = (await upRes.json()) as { messageId: number; size: number };
    expect(uploaded.messageId).toBeGreaterThan(0);
    expect(uploaded.size).toBe(payload.byteLength);

    // Download via bridge
    const dlRes = await fetch(`${info.baseUrl}/_telecloud/bridge/download/${uploaded.messageId}`, {
      headers: { 'X-TeleCloud-Token': info.token },
    });
    expect(dlRes.status).toBe(200);
    const dlBytes = new Uint8Array(await dlRes.arrayBuffer());
    expect(new TextDecoder().decode(dlBytes)).toBe('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');

    // Save index with that video item + a Vault item
    const idxRes = await fetch(`${info.baseUrl}/_telecloud/bridge/index`, {
      headers: { 'X-TeleCloud-Token': info.token },
    });
    const idxJson = (await idxRes.json()) as { index: TeleCloudIndex };
    const videoItem: DriveItem = {
      id: 'vid-1',
      type: 'file',
      name: 'demo.mp4',
      parentId: 'root',
      size: payload.byteLength,
      mimeType: 'video/mp4',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [{ messageId: uploaded.messageId, size: payload.byteLength, partIndex: 0 }],
    };
    const vaultItem: DriveItem = {
      ...videoItem,
      id: 'vault-vid-1',
      isVault: true,
    };

    const saveRes = await fetch(`${info.baseUrl}/_telecloud/bridge/index/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TeleCloud-Token': info.token,
      },
      body: JSON.stringify({
        index: {
          ...idxJson.index,
          updatedAt: Date.now(),
          items: [...idxJson.index.items, videoItem, vaultItem],
        },
      }),
    });
    expect(saveRes.status).toBe(200);

    // Reject unauthenticated stream requests
    const unauthStream = await fetch(`${info.baseUrl}/_telecloud/stream/vid-1`);
    expect(unauthStream.status).toBe(401);

    // Reject Vault streaming (403)
    const vaultStream = await fetch(
      `${info.baseUrl}/_telecloud/stream/vault-vid-1?token=${encodeURIComponent(info.token)}`,
    );
    expect(vaultStream.status).toBe(403);

    // Full stream (200)
    const fullStream = await fetch(
      `${info.baseUrl}/_telecloud/stream/vid-1?token=${encodeURIComponent(info.token)}`,
    );
    expect(fullStream.status).toBe(200);
    expect(fullStream.headers.get('accept-ranges')).toBe('bytes');
    expect(await fullStream.text()).toBe('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');

    // RFC 7233 Partial Content (206)
    const rangeStream = await fetch(
      `${info.baseUrl}/_telecloud/stream/vid-1?token=${encodeURIComponent(info.token)}`,
      { headers: { Range: 'bytes=10-15' } },
    );
    expect(rangeStream.status).toBe(206);
    expect(rangeStream.headers.get('content-range')).toBe(`bytes 10-15/${payload.byteLength}`);
    expect(await rangeStream.text()).toBe('ABCDEF');

    // RFC 7233 §2.1: past-EOF end clamps to totalSize - 1 instead of 416
    const clampedRange = await fetch(
      `${info.baseUrl}/_telecloud/stream/vid-1?token=${encodeURIComponent(info.token)}`,
      { headers: { Range: 'bytes=30-99999' } },
    );
    expect(clampedRange.status).toBe(206);
    expect(clampedRange.headers.get('content-range')).toBe(
      `bytes 30-${payload.byteLength - 1}/${payload.byteLength}`,
    );
    expect(await clampedRange.text()).toBe('UVWXYZ');

    // Empty range bytes=- returns 416
    const emptyRange = await fetch(
      `${info.baseUrl}/_telecloud/stream/vid-1?token=${encodeURIComponent(info.token)}`,
      { headers: { Range: 'bytes=-' } },
    );
    expect(emptyRange.status).toBe(416);

    // Invalid Range (416)
    const badRange = await fetch(
      `${info.baseUrl}/_telecloud/stream/vid-1?token=${encodeURIComponent(info.token)}`,
      { headers: { Range: 'bytes=999-1000' } },
    );
    expect(badRange.status).toBe(416);

    // Watch folder security: reject watching daemon's own session directory
    const selfWatchRes = await fetch(`${info.baseUrl}/_telecloud/watch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TeleCloud-Token': info.token,
      },
      body: JSON.stringify({ action: 'add', localPath: path.dirname(sessionFile) }),
    });
    expect(selfWatchRes.status).toBe(400);
  });

  it('supports QR login flow via /_telecloud/auth/qr/start and /status', async () => {
    const { info } = await startTestDaemon();

    const startRes = await fetch(`${info.baseUrl}/_telecloud/auth/qr/start`, {
      method: 'POST',
      headers: { 'X-TeleCloud-Token': info.token },
    });
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.qrUrl).toBe('tg://login?token=fake-qr-token');

    // Poll until authenticated
    let finalStatus = startJson.status;
    for (let i = 0; i < 15 && finalStatus !== 'authenticated'; i++) {
      await new Promise((r) => setTimeout(r, 30));
      const pollRes = await fetch(`${info.baseUrl}/_telecloud/auth/qr/status`, {
        headers: { 'X-TeleCloud-Token': info.token },
      });
      const pollJson = await pollRes.json();
      finalStatus = pollJson.status;
    }
    expect(finalStatus).toBe('authenticated');
  });
});
