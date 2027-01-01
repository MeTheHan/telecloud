// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as http from 'node:http';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { LocalDiskCache } from '../diskCache';
import { TeleCloudWebDavServer } from '../webdavServer';
import { TeleCloudDaemon } from '../server';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';
import type { TeleCloudIndex } from '../../../src/types/drive';

function httpReq(
  port: number,
  method: string,
  urlPath: string,
  opts: { headers?: Record<string, string>; body?: Buffer | string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, method, path: urlPath, headers: opts.headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
        );
      },
    );
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

describe('Faz 2 review regression fixes', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-rev2-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('enforces X-TeleCloud-Token and Host validation on Control API (Critical #1)', async () => {
    const transport = new MockTelegramTransport({ seedDemoFiles: true });
    const daemon = new TeleCloudDaemon({ port: 0, cacheDir: tmpDir, transport, syncIntervalMs: 60_000 });
    const { port, token } = await daemon.start();
    try {
      // Missing token on POST -> 401
      const noToken = await httpReq(port, 'POST', '/_telecloud/cache/clear');
      expect(noToken.status).toBe(401);

      // DNS rebinding Host header -> 403
      const badHost = await httpReq(port, 'GET', '/_telecloud/status', {
        headers: { Host: 'evil.attacker.com' },
      });
      expect(badHost.status).toBe(403);

      // Valid token succeeds
      const ok = await httpReq(port, 'POST', '/_telecloud/cache/clear', {
        headers: { 'X-TeleCloud-Token': token },
      });
      expect(ok.status).toBe(200);

      // Windows WebClient root OPTIONS & PROPFIND probe must succeed (not 404!)
      const rootOpt = await httpReq(port, 'OPTIONS', '/');
      expect(rootOpt.status).toBe(200);
      expect(rootOpt.headers.dav).toContain('1, 2');
      const rootProp = await httpReq(port, 'PROPFIND', '/', { headers: { Depth: '0' } });
      expect(rootProp.status).toBe(207);

      // Tauri 2 Windows WebView2 HTTPS scheme origin must be allowed while foreign origins stay blocked
      const tauriHttps = await httpReq(port, 'GET', '/_telecloud/status', {
        headers: { Origin: 'https://tauri.localhost' },
      });
      expect(tauriHttps.status).toBe(200);
      const foreignOrigin = await httpReq(port, 'GET', '/_telecloud/status', {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(foreignOrigin.status).toBe(403);
    } finally {
      await daemon.stop();
    }
  }, 15_000);

  it('never drops v2 PUT arriving while v1 flush is in flight, protects COPY chunks, prevents same-path MOVE self-trash, supports suffix Range, and rejects PUT on folder (Critical #2-#4, Important #12-#13)', async () => {
    let releaseFirstUpload!: () => void;
    const firstUploadBlocking = new Promise<void>((r) => {
      releaseFirstUpload = r;
    });
    let uploadCall = 0;

    const transport = new MockTelegramTransport({
      seedDemoFiles: true,
      beforeUpload: async () => {
        uploadCall++;
        if (uploadCall === 1) {
          await firstUploadBlocking;
        }
      },
    });
    await transport.connect();
    let index: TeleCloudIndex = (await transport.loadPinnedIndex())!;
    const cache = new LocalDiskCache(tmpDir, 50 * 1024 * 1024);
    await cache.init();

    const dav = new TeleCloudWebDavServer({
      getIndex: () => index,
      setIndex: (n) => {
        index = n;
      },
      transport,
      cache,
      isOnline: () => true,
      getVaultState: () => ({ unlocked: false, mountVault: false, vaultKey: null }),
      flushDebounceMs: 10,
    });

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const subPath = url.pathname.startsWith('/dav') ? url.pathname.slice(4) || '/' : url.pathname;
      void dav.handleRequest(req, res, subPath);
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port));
    });

    try {
      // Critical #2: v1 starts flushing, v2 arrives while v1 is in flight
      await httpReq(port, 'PUT', '/dav/race.txt', { body: 'VERSION_ONE' });
      await new Promise((r) => setTimeout(r, 30)); // let v1 enter uploadFile
      await httpReq(port, 'PUT', '/dav/race.txt', { body: 'VERSION_TWO_FINAL' });
      releaseFirstUpload();
      await dav.flushPendingWrites();

      // Clear cache and read back from Telegram to prove v2 actually uploaded!
      await cache.clearClean();
      const readBack = await httpReq(port, 'GET', '/dav/race.txt');
      expect(readBack.status).toBe(200);
      expect(readBack.body.toString('utf8')).toBe('VERSION_TWO_FINAL');
      expect(readBack.headers.etag).toBeDefined();

      // Important #13: suffix Range bytes=-5 returns last 5 bytes ("FINAL")
      const suffixRes = await httpReq(port, 'GET', '/dav/race.txt', {
        headers: { Range: 'bytes=-5' },
      });
      expect(suffixRes.status).toBe(206);
      expect(suffixRes.body.toString('utf8')).toBe('FINAL');

      // Critical #3: COPY then overwrite original must NOT delete copy's Telegram chunk
      const copyRes = await httpReq(port, 'COPY', '/dav/race.txt', {
        headers: { Destination: `http://127.0.0.1:${port}/dav/race-copy.txt` },
      });
      expect(copyRes.status).toBe(201);
      await httpReq(port, 'PUT', '/dav/race.txt', { body: 'OVERWRITTEN' });
      await dav.flushPendingWrites();
      await cache.clearClean();
      const copyRead = await httpReq(port, 'GET', '/dav/race-copy.txt');
      expect(copyRead.status).toBe(200);
      expect(copyRead.body.toString('utf8')).toBe('VERSION_TWO_FINAL');

      // Critical #4: Same-path MOVE does not self-trash
      const sameMove = await httpReq(port, 'MOVE', '/dav/race.txt', {
        headers: { Destination: `http://127.0.0.1:${port}/dav/race.txt` },
      });
      expect([200, 204]).toContain(sameMove.status);
      expect(index.items.find((i) => i.name === 'race.txt')?.trashedAt).toBeNull();

      // Important #12: PUT onto existing folder returns 405
      const putOnFolder = await httpReq(port, 'PUT', '/dav/Belgelerim', { body: 'nope' });
      expect(putOnFolder.status).toBe(405);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
