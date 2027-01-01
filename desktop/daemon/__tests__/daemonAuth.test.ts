// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { TeleCloudDaemon } from '../server';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';

class FakeLiveTelegramTransport extends MockTelegramTransport {
  override readonly mode = 'telegram' as unknown as 'demo';
  private savedSession = 'live-session-token-xyz';

  override getSessionString(): string {
    return this.savedSession;
  }

  override async getCurrentUser() {
    return { id: 'real-99', firstName: 'Metehan', username: 'metehan' };
  }
}

describe('TeleCloudDaemon real Telegram auth & session persistence', () => {
  let tmpDir: string;
  let sessionFile: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-auth-'));
    sessionFile = path.join(tmpDir, 'session.txt');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('authenticates via /_telecloud/auth/phone + /code, persists session, auto-restores on restart, and clears on logout', async () => {
    const daemon = new TeleCloudDaemon({
      port: 0,
      cacheDir: path.join(tmpDir, 'cache'),
      sessionFile,
      apiCredentials: { apiId: 12345, apiHash: 'testhash' },
      transport: new MockTelegramTransport({ seedDemoFiles: true }),
      createTelegramTransport: () => new FakeLiveTelegramTransport({ seedDemoFiles: false }),
      syncIntervalMs: 60_000,
    });

    const { baseUrl, token } = await daemon.start();
    const headers = { 'Content-Type': 'application/json', 'X-TeleCloud-Token': token };

    // 1. Send phone number
    const phoneRes = await fetch(`${baseUrl}/_telecloud/auth/phone`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ phoneNumber: '+905551234567' }),
    });
    expect(phoneRes.status).toBe(200);

    // 2. Submit verification code -> switches daemon to real Telegram transport & writes session file
    const codeRes = await fetch(`${baseUrl}/_telecloud/auth/code`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code: '12345' }),
    });
    expect(codeRes.status).toBe(200);
    const codeData = (await codeRes.json()) as { step: string; user?: { firstName: string } };
    expect(codeData.step).toBe('authenticated');
    expect(codeData.user?.firstName).toBe('Metehan');

    const persisted = await fs.readFile(sessionFile, 'utf8');
    expect(persisted.trim()).toBe('live-session-token-xyz');

    await daemon.stop();

    // 3. New daemon instance automatically restores session from sessionFile without login!
    const daemon2 = new TeleCloudDaemon({
      port: 0,
      cacheDir: path.join(tmpDir, 'cache'),
      sessionFile,
      apiCredentials: { apiId: 12345, apiHash: 'testhash' },
      createTelegramTransport: () => new FakeLiveTelegramTransport({ seedDemoFiles: false }),
      syncIntervalMs: 60_000,
    });
    const info2 = await daemon2.start();
    const statusRes = await fetch(`${info2.baseUrl}/_telecloud/status`);
    const status = (await statusRes.json()) as { authenticated: boolean; user?: { firstName: string } };
    expect(status.authenticated).toBe(true);
    expect(status.user?.firstName).toBe('Metehan');

    // 4. Logout clears persisted session file
    const logoutRes = await fetch(`${info2.baseUrl}/_telecloud/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TeleCloud-Token': info2.token },
    });
    expect(logoutRes.status).toBe(200);
    await expect(fs.access(sessionFile)).rejects.toThrow();

    await daemon2.stop();
  }, 15_000);
});
