// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { TeleCloudDaemon } from '../server';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';
import { upsertItem } from '../../../src/lib/indexSync';

describe('TeleCloudDaemon (Control API, 15s pull-merge-push sync, graceful unmount)', () => {
  let tmpDir: string;
  let daemon: TeleCloudDaemon;
  let transport: MockTelegramTransport;
  let execSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-daemon-'));
    transport = new MockTelegramTransport({ seedDemoFiles: true });
    execSpy = vi.fn(async (file: string, args: string[]) => {
      if (file === 'powershell' && args.join(' ').includes('Get-PSDrive')) {
        return { stdout: 'C\n', stderr: '' };
      }
      if (file === 'powershell' && args.join(' ').includes('Get-Service WebClient')) {
        return { stdout: 'Running\n', stderr: '' };
      }
      if (file === 'reg') {
        return { stdout: '    FileSizeLimitInBytes    REG_DWORD    0x2faf080\r\n', stderr: '' };
      }
      return { stdout: 'OK\n', stderr: '' };
    });

    daemon = new TeleCloudDaemon({
      port: 0,
      cacheDir: tmpDir,
      transport,
      platform: 'win32',
      execCommand: execSpy,
      syncIntervalMs: 60_000,
    });
  });

  afterEach(async () => {
    await daemon.stop();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('serves /_telecloud/status, updates cache limit, mounts/unmounts cleanly on stop, and merges remote changes on sync (Review Focus #5)', async () => {
    const { baseUrl, webdavUrl, token } = await daemon.start();
    const headers = {
      'Content-Type': 'application/json',
      'X-TeleCloud-Token': token,
    };

    const statusRes = await fetch(`${baseUrl}/_telecloud/status`, { headers });
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as {
      authenticated: boolean;
      mount: { mounted: boolean; webdavUrl: string };
      cache: { maxBytes: number };
    };
    expect(status.authenticated).toBe(true);
    expect(status.mount.webdavUrl).toBe(webdavUrl);

    // Mount drive T:
    const mountRes = await fetch(`${baseUrl}/_telecloud/mount`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ driveLetter: 'T' }),
    });
    expect(mountRes.status).toBe(200);
    const mountData = (await mountRes.json()) as { mounted: boolean; driveLetter: string };
    expect(mountData.mounted).toBe(true);
    expect(mountData.driveLetter).toBe('T');

    // Update cache limit to 2 GB
    const limitRes = await fetch(`${baseUrl}/_telecloud/cache/limit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ maxBytes: 2 * 1024 * 1024 * 1024 }),
    });
    expect(limitRes.status).toBe(200);
    const limitData = (await limitRes.json()) as { maxBytes: number };
    expect(limitData.maxBytes).toBe(2 * 1024 * 1024 * 1024);

    // Simulate remote upload from phone PWA -> sync merges it into daemon WebDAV view
    const remoteIdx = (await transport.loadPinnedIndex())!;
    const phoneItem = upsertItem(remoteIdx, {
      id: 'from-phone-1',
      type: 'file',
      name: 'TelefondanFoto.jpg',
      parentId: 'root',
      size: 4096,
      mimeType: 'image/jpeg',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [],
    });
    await transport.savePinnedIndex(phoneItem);

    const syncRes = await fetch(`${baseUrl}/_telecloud/sync`, { method: 'POST', headers });
    expect(syncRes.status).toBe(200);

    const propRes = await fetch(webdavUrl, { method: 'PROPFIND', headers: { Depth: '1' } });
    expect(propRes.status).toBe(207);
    expect(await propRes.text()).toContain('TelefondanFoto.jpg');

    // Graceful shutdown unmounts T:
    await daemon.stop();
    expect(
      execSpy.mock.calls.some(
        ([file, args]) => file === 'net' && Array.isArray(args) && args.includes('/delete'),
      ),
    ).toBe(true);
  });
});
