// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as http from 'node:http';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { LocalDiskCache } from '../diskCache';
import { TeleCloudWebDavServer, VIRTUAL_FREE_SPACE_BYTES } from '../webdavServer';
import { isOsJunkPath } from '../osJunkFilter';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';
import { createVaultConfig } from '../../../src/lib/crypto';
import type { TeleCloudIndex } from '../../../src/types/drive';

function httpReq(
  port: number,
  method: string,
  urlPath: string,
  opts: { headers?: Record<string, string>; body?: Buffer | string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: urlPath,
        headers: opts.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    if (opts.body !== undefined) {
      req.write(opts.body);
    }
    req.end();
  });
}

describe('TeleCloudWebDavServer (real loopback HTTP)', () => {
  let tmpDir: string;
  let server: http.Server;
  let port: number;
  let transport: MockTelegramTransport;
  let cache: LocalDiskCache;
  let index: TeleCloudIndex;
  let online = true;
  let vaultKey: CryptoKey | null = null;
  let mountVault = false;
  let dav: TeleCloudWebDavServer;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'telecloud-dav-'));
    transport = new MockTelegramTransport({ seedDemoFiles: true });
    await transport.connect();
    index = (await transport.loadPinnedIndex())!;
    cache = new LocalDiskCache(tmpDir, 50 * 1024 * 1024);
    await cache.init();
    online = true;
    vaultKey = null;
    mountVault = false;

    dav = new TeleCloudWebDavServer({
      getIndex: () => index,
      setIndex: (next) => {
        index = next;
      },
      transport,
      cache,
      isOnline: () => online,
      getVaultState: () => ({ unlocked: Boolean(vaultKey), mountVault, vaultKey }),
      onMutated: async () => {
        await transport.savePinnedIndex(index);
      },
      flushDebounceMs: 30,
    });

    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const subPath = url.pathname.startsWith('/dav') ? url.pathname.slice(4) || '/' : url.pathname;
      void dav.handleRequest(req, res, subPath);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        port = addr.port;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await dav.flushPendingWrites();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('identifies OS junk paths accurately', () => {
    expect(isOsJunkPath('/Thumbs.db')).toBe(true);
    expect(isOsJunkPath('/Belgelerim/desktop.ini')).toBe(true);
    expect(isOsJunkPath('/.DS_Store')).toBe(true);
    expect(isOsJunkPath('/._photo.jpg')).toBe(true);
    expect(isOsJunkPath('/~$rapor.docx')).toBe(true);
    expect(isOsJunkPath('/rapor.docx')).toBe(false);
  });

  it('responds to OPTIONS, PROPFIND (with 10 TB virtual quota), and Range GET (206)', async () => {
    const opt = await httpReq(port, 'OPTIONS', '/dav/');
    expect(opt.status).toBe(200);
    expect(opt.headers.dav).toContain('1, 2');
    expect(opt.headers['ms-author-via']).toBe('DAV');
    expect(opt.headers.allow).toContain('LOCK');
    expect(opt.headers.allow).toContain('UNLOCK');

    const prop = await httpReq(port, 'PROPFIND', '/dav/', { headers: { Depth: '1' } });
    expect(prop.status).toBe(207);
    const xml = prop.body.toString('utf8');
    expect(xml).toContain('Belgelerim');
    expect(xml).toContain('Hosgeldiniz.txt');
    expect(xml).toContain(String(VIRTUAL_FREE_SPACE_BYTES));

    const rangeRes = await httpReq(port, 'GET', '/dav/Hosgeldiniz.txt', {
      headers: { Range: 'bytes=0-8' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.body.toString('utf8')).toBe('TeleCloud');
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-8\/\d+$/);
  });

  it('coalesces Explorer 0-byte PUT -> LOCK -> PUT -> UNLOCK into 1 Telegram upload and absorbs OS junk (Review Focus #2)', async () => {
    const beforeMsgs = (await transport.listChannelMessages()).length;

    // 1. OS junk files absorbed in memory, never hit Telegram/index
    const junkRes = await httpReq(port, 'PUT', '/dav/Thumbs.db', { body: 'junk' });
    expect([200, 201, 204]).toContain(junkRes.status);
    const officeTmp = await httpReq(port, 'PUT', '/dav/~$teklif.docx', { body: 'tmp' });
    expect([200, 201, 204]).toContain(officeTmp.status);
    expect(index.items.some((i) => i.name === 'Thumbs.db' || i.name.startsWith('~$'))).toBe(false);

    // 2. Windows Explorer write sequence
    const putZero = await httpReq(port, 'PUT', '/dav/merhaba.txt', { body: '' });
    expect([200, 201]).toContain(putZero.status);

    const lockRes = await httpReq(port, 'LOCK', '/dav/merhaba.txt');
    expect(lockRes.status).toBe(200);
    const lockToken = String(lockRes.headers['lock-token'] ?? '');
    expect(lockToken).toContain('opaquelocktoken:');

    const putReal = await httpReq(port, 'PUT', '/dav/merhaba.txt', {
      headers: { If: `(${lockToken})` },
      body: 'Merhaba TeleCloud Disk!',
    });
    expect([200, 201, 204]).toContain(putReal.status);

    const unlockRes = await httpReq(port, 'UNLOCK', '/dav/merhaba.txt', {
      headers: { 'Lock-Token': lockToken },
    });
    expect(unlockRes.status).toBe(204);
    await dav.flushPendingWrites();

    const afterMsgs = (await transport.listChannelMessages()).length;
    expect(afterMsgs - beforeMsgs).toBe(1);

    const readBack = await httpReq(port, 'GET', '/dav/merhaba.txt');
    expect(readBack.status).toBe(200);
    expect(readBack.body.toString('utf8')).toBe('Merhaba TeleCloud Disk!');
  });

  it('soft-deletes to Trash on DELETE and updates existing item in place on PUT overwrite (Review Focus #3)', async () => {
    const orig = index.items.find((i) => i.name === 'Hosgeldiniz.txt')!;
    const origMsgId = orig.chunks[0].messageId;

    // Overwrite in place preserves id & starred, deletes old chunk after upload
    const overwriteRes = await httpReq(port, 'PUT', '/dav/Hosgeldiniz.txt', {
      body: 'Guncel icerik v2',
    });
    expect([200, 201, 204]).toContain(overwriteRes.status);
    await dav.flushPendingWrites();

    const updated = index.items.find((i) => i.id === orig.id)!;
    expect(updated.starred).toBe(true);
    expect(updated.chunks[0].messageId).not.toBe(origMsgId);
    const remainingMsgs = await transport.listChannelMessages();
    expect(remainingMsgs.some((m) => m.messageId === origMsgId)).toBe(false);

    // MKCOL + MOVE
    const mk = await httpReq(port, 'MKCOL', '/dav/Arsiv');
    expect(mk.status).toBe(201);
    const mv = await httpReq(port, 'MOVE', '/dav/Hosgeldiniz.txt', {
      headers: { Destination: `http://127.0.0.1:${port}/dav/Arsiv/Notlar.txt` },
    });
    expect([201, 204]).toContain(mv.status);
    expect(index.items.find((i) => i.id === orig.id)?.name).toBe('Notlar.txt');

    // DELETE soft-deletes into Trash and keeps Telegram chunk intact
    const del = await httpReq(port, 'DELETE', '/dav/Arsiv/Notlar.txt');
    expect(del.status).toBe(204);
    const trashed = index.items.find((i) => i.id === orig.id)!;
    expect(trashed.trashedAt).not.toBeNull();
    const msgsAfterDel = await transport.listChannelMessages();
    expect(msgsAfterDel.some((m) => m.messageId === trashed.chunks[0].messageId)).toBe(true);
  });

  it('stores Vault cache encrypted (TCV1) on SSD and returns 503 on offline writes while serving cached GETs (Review Focus #4)', async () => {
    const { config, masterKey } = await createVaultConfig('kasa123', 1000);
    index.vaultConfig = config;
    vaultKey = masterKey;
    mountVault = true;

    const putVault = await httpReq(port, 'PUT', '/dav/Kasa/sifreler.txt', {
      body: 'SUPER_SECRET_PIN_9999',
    });
    expect([200, 201, 204]).toContain(putVault.status);
    await dav.flushPendingWrites();

    const vaultItem = index.items.find((i) => i.isVault)!;
    expect(vaultItem).toBeDefined();
    expect(vaultItem.name).not.toContain('sifreler');

    // Verify SSD cache file is TCV1 encrypted (zero plaintext on disk!)
    const diskBytes = await cache.readBuffer(vaultItem.id);
    expect(diskBytes).not.toBeNull();
    expect(new TextDecoder().decode(diskBytes!.slice(0, 4))).toBe('TCV1');
    expect(Buffer.from(diskBytes!).toString('utf8')).not.toContain('SUPER_SECRET_PIN');

    // Reading via WebDAV decrypts transparently in memory
    const getVault = await httpReq(port, 'GET', '/dav/Kasa/sifreler.txt');
    expect(getVault.status).toBe(200);
    expect(getVault.body.toString('utf8')).toBe('SUPER_SECRET_PIN_9999');

    // Offline mode: cached GET works (200), writes rejected (503)
    online = false;
    const offlineRead = await httpReq(port, 'GET', '/dav/Kasa/sifreler.txt');
    expect(offlineRead.status).toBe(200);
    const offlineWrite = await httpReq(port, 'PUT', '/dav/yeni.txt', { body: 'nope' });
    expect(offlineWrite.status).toBe(503);
    const offlineMkcol = await httpReq(port, 'MKCOL', '/dav/YeniKlasor');
    expect(offlineMkcol.status).toBe(503);
    const offlineDel = await httpReq(port, 'DELETE', '/dav/Belgelerim');
    expect(offlineDel.status).toBe(503);
  });
});
