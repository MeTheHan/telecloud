import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { DriveItem, TeleCloudIndex, TelegramTransport, TelegramUser } from '../../src/types/drive';
import { unlockVault } from '../../src/lib/crypto';
import { createEmptyIndex, mergeIndexes } from '../../src/lib/indexSync';
import { normalizePhoneNumber } from '../../src/lib/phone';
import { GramJsTransport, type GramJsCredentials } from '../../src/lib/telegram/gramJsTransport';
import { MockTelegramTransport } from '../../src/lib/telegram/mockTransport';
import { LocalDiskCache, type CacheStats } from './diskCache';
import { MountManager, type ExecCommandFn, type MountStatus } from './mountManager';
import { TeleCloudWebDavServer } from './webdavServer';
import {
  getWindowsAutostartEnabled,
  loadDesktopPrefs,
  resolveTeleCloudExePath,
  saveDesktopPrefs,
  setWindowsAutostartEnabled,
  type DesktopPrefs,
} from './autostart';
import {
  WatchSyncManager,
  type WatchFolderConfig,
  type WatchFolderRuntimeStatus,
} from './watchSync';

export const DEFAULT_DAEMON_PORT = 47821;
const DEFAULT_SYNC_INTERVAL_MS = 15_000;

export interface DaemonOptions {
  port?: number;
  cacheDir?: string;
  cacheMaxBytes?: number;
  sessionFile?: string;
  prefsFile?: string;
  appExePath?: string;
  apiCredentials?: GramJsCredentials | null;
  createTelegramTransport?: (creds: GramJsCredentials) => TelegramTransport;
  transport?: TelegramTransport;
  platform?: string;
  execCommand?: ExecCommandFn;
  syncIntervalMs?: number;
  deviceId?: string;
}

export interface DaemonStatusPayload {
  authenticated: boolean;
  hasApiCredentials: boolean;
  mode: 'telegram' | 'demo' | null;
  user: TelegramUser | null;
  online: boolean;
  syncing: boolean;
  lastSyncedAt: number | null;
  vaultUnlocked: boolean;
  mountVault: boolean;
  autostart: boolean;
  autoMount: boolean;
  preferredDriveLetter: string;
  watchFolders: WatchFolderRuntimeStatus[];
  token: string;
  mount: MountStatus;
  cache: CacheStats;
}

function isAllowedHost(host: string | undefined): boolean {
  if (!host) return true;
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host.trim());
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return (
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    origin === 'tauri://localhost' ||
    origin === 'http://tauri.localhost' ||
    origin === 'https://tauri.localhost'
  );
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.from(c)));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(text) as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req: http.IncomingMessage): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.from(c)));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      resolve(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

export class TeleCloudDaemon {
  private readonly opts: DaemonOptions;
  private readonly baseDir: string;
  private readonly cache: LocalDiskCache;
  private readonly sessionFile: string;
  private readonly prefsFile: string;
  private readonly appExePath: string;
  private readonly watchSync: WatchSyncManager;
  private readonly token: string;
  private readonly streamDownloads = new Map<string, Promise<string>>();
  private readonly ephemeralStreamFiles = new Set<string>();
  private prefs: DesktopPrefs = { autoMount: false, preferredDriveLetter: 'T', watchFolders: [] };
  private transport: TelegramTransport | null;
  private pendingAuthTransport: TelegramTransport | null = null;
  private pendingQrState: {
    status: 'waiting' | 'password_required' | 'authenticated' | 'error';
    url: string | null;
    error: string | null;
    passwordResolver: ((pwd: string) => void) | null;
    donePromise: Promise<void> | null;
  } | null = null;
  private index: TeleCloudIndex;
  private user: TelegramUser | null = null;
  private authenticated = false;
  private online = true;
  private syncing = false;
  private lastSyncedAt: number | null = null;
  private vaultKey: CryptoKey | null = null;
  private mountVault = false;

  private server: http.Server | null = null;
  private davServer: TeleCloudWebDavServer | null = null;
  private mountManager: MountManager | null = null;
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private syncChain: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(opts: DaemonOptions = {}) {
    this.opts = opts;
    const activePlatform = opts.platform ?? process.platform;
    this.baseDir =
      activePlatform === 'win32'
        ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'TeleCloud')
        : path.join(os.homedir(), '.telecloud');
    this.cache = new LocalDiskCache(opts.cacheDir ?? path.join(this.baseDir, 'cache'), opts.cacheMaxBytes);
    this.sessionFile = opts.sessionFile ?? path.join(this.baseDir, 'session.txt');
    this.prefsFile = opts.prefsFile ?? path.join(this.baseDir, 'desktop-prefs.json');
    this.appExePath = opts.appExePath ?? resolveTeleCloudExePath();
    this.transport = opts.transport ?? null;
    this.index = createEmptyIndex(opts.deviceId ?? `desktop-${os.hostname()}`);
    this.token = globalThis.crypto.randomUUID();
    const watchStateFile = path.join(path.dirname(this.prefsFile), 'watch-state.json');
    this.watchSync = new WatchSyncManager({
      stateFile: watchStateFile,
      getTransport: () => this.transport,
      getIndex: () => this.index,
      setIndex: (next) => {
        this.index = next;
      },
      isOnline: () => this.online && this.authenticated,
      onMutated: async () => {
        await this.pullMergePush();
      },
    });
  }

  private createLiveTransport(): TelegramTransport {
    const creds = this.opts.apiCredentials;
    if (!creds || !creds.apiId || !creds.apiHash) {
      throw new Error('Telegram API credentials (.env.local) are not configured on daemon');
    }
    if (this.opts.createTelegramTransport) {
      return this.opts.createTelegramTransport(creds);
    }
    return new GramJsTransport(creds);
  }

  private async loadSavedSession(): Promise<string | null> {
    try {
      const content = (await fs.readFile(this.sessionFile, 'utf8')).trim();
      return content || null;
    } catch {
      return null;
    }
  }

  private async persistSession(session: string): Promise<void> {
    if (!session.trim()) return;
    await fs.mkdir(path.dirname(this.sessionFile), { recursive: true });
    await fs.writeFile(this.sessionFile, session.trim(), { encoding: 'utf8', mode: 0o600 });
  }

  private async deleteSavedSession(): Promise<void> {
    await fs.unlink(this.sessionFile).catch(() => {});
  }

  private async initializeTransport(
    transport: TelegramTransport,
    opts: { session?: string; resetIndex?: boolean } = {},
  ): Promise<void> {
    if (this.transport && this.transport !== transport) {
      await this.davServer?.flushPendingWrites().catch(() => {});
      await this.transport.disconnect().catch(() => {});
    }
    this.transport = transport;
    if (opts.resetIndex) {
      this.index = createEmptyIndex(this.opts.deviceId ?? `desktop-${os.hostname()}`);
      this.vaultKey = null;
      this.mountVault = false;
    }
    const authorized = await transport.connect(opts.session);
    if (!authorized && opts.session) {
      throw new Error('Saved Telegram session expired');
    }
    await transport.ensureStorageChannel();
    this.user = await transport.getCurrentUser();
    const remote = await transport.loadPinnedIndex();
    if (remote) {
      this.index = opts.resetIndex ? remote : mergeIndexes(this.index, remote);
    }
    this.authenticated = true;
    this.lastSyncedAt = Date.now();
    this.rebuildDavServer();
    await this.davServer?.recoverDirtyEntries();
    if (this.prefs.watchFolders?.length) {
      await this.watchSync.setFolders(this.prefs.watchFolders);
    }
  }

  private rebuildDavServer(): void {
    if (!this.transport) return;
    this.davServer = new TeleCloudWebDavServer({
      getIndex: () => this.index,
      setIndex: (next) => {
        this.index = next;
      },
      transport: this.transport,
      cache: this.cache,
      isOnline: () => this.online,
      getVaultState: () => ({
        unlocked: Boolean(this.vaultKey),
        mountVault: this.mountVault,
        vaultKey: this.vaultKey,
      }),
      onMutated: async () => {
        await this.pullMergePush();
      },
    });
  }

  private enqueueSync(op: () => Promise<void>): Promise<void> {
    this.syncChain = this.syncChain.then(op, op);
    return this.syncChain;
  }

  async pullAndMerge(): Promise<void> {
    if (!this.transport || !this.online) return;
    await this.enqueueSync(async () => {
      if (!this.transport || !this.online) return;
      this.syncing = true;
      try {
        const remote = await this.transport.loadPinnedIndex();
        if (remote) {
          this.index = mergeIndexes(this.index, remote);
        }
        this.lastSyncedAt = Date.now();
      } finally {
        this.syncing = false;
      }
    });
  }

  async pullMergePush(): Promise<void> {
    if (!this.transport || !this.online) return;
    await this.enqueueSync(async () => {
      if (!this.transport || !this.online) return;
      this.syncing = true;
      try {
        const remote = await this.transport.loadPinnedIndex();
        if (remote) {
          this.index = mergeIndexes(this.index, remote);
        }
        await this.transport.savePinnedIndex(this.index);
        this.lastSyncedAt = Date.now();
      } finally {
        this.syncing = false;
      }
    });
  }

  async start(): Promise<{ port: number; baseUrl: string; webdavUrl: string; token: string }> {
    this.stopped = false;
    await this.cache.init();

    // Prefer persisted real Telegram session if available
    const savedSession = await this.loadSavedSession();
    let restoredLive = false;
    if (savedSession && this.opts.apiCredentials) {
      try {
        const live = this.createLiveTransport();
        await this.initializeTransport(live, { session: savedSession, resetIndex: true });
        restoredLive = true;
      } catch {
        // Session expired or offline; fall back to provided transport
      }
    }

    if (!restoredLive && this.transport) {
      await this.initializeTransport(this.transport);
    }

    this.server = http.createServer((req, res) => {
      void this.routeRequest(req, res);
    });

    const requestedPort = this.opts.port ?? DEFAULT_DAEMON_PORT;
    const actualPort = await new Promise<number>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(requestedPort, '127.0.0.1', () => {
        const addr = this.server!.address() as { port: number };
        resolve(addr.port);
      });
    });

    const baseUrl = `http://127.0.0.1:${actualPort}`;
    const webdavUrl = `${baseUrl}/TeleCloud`;
    this.mountManager = new MountManager(webdavUrl, {
      platform: this.opts.platform,
      execCommand: this.opts.execCommand,
    });

    this.prefs = await loadDesktopPrefs(this.prefsFile);
    await this.watchSync.setFolders(this.prefs.watchFolders ?? []);
    const activePlatform = this.opts.platform ?? process.platform;
    if (this.prefs.autoMount && this.authenticated && activePlatform === 'win32') {
      await this.mountManager.mount(this.prefs.preferredDriveLetter).catch(() => {});
    }

    const intervalMs = this.opts.syncIntervalMs ?? DEFAULT_SYNC_INTERVAL_MS;
    this.syncTimer = setInterval(() => {
      void this.pullAndMerge().catch(() => {});
    }, intervalMs);

    return { port: actualPort, baseUrl, webdavUrl, token: this.token };
  }

  private async cleanupEphemeralStreams(): Promise<void> {
    for (const filePath of Array.from(this.ephemeralStreamFiles)) {
      this.ephemeralStreamFiles.delete(filePath);
      await fs.unlink(filePath).catch(() => {});
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.watchSync.stopAll();
    await this.cleanupEphemeralStreams();
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.davServer) {
      await this.davServer.flushPendingWrites().catch(() => {});
    }
    if (this.mountManager) {
      await this.mountManager.unmount().catch(() => {});
    }
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }

  private async routeRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!isAllowedHost(req.headers.host)) {
      sendJson(res, 403, { error: 'Forbidden host' });
      return;
    }

    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-TeleCloud-Token, X-Filename, X-Caption, Range',
      );
      res.setHeader(
        'Access-Control-Expose-Headers',
        'Content-Range, Accept-Ranges, Content-Length',
      );
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/_telecloud')) {
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (origin && !isAllowedOrigin(origin)) {
        sendJson(res, 403, { error: 'Forbidden origin' });
        return;
      }
      await this.handleControlApi(req, res, url.pathname, url);
      return;
    }

    if (url.pathname === '/' && (req.method === 'OPTIONS' || req.method === 'PROPFIND' || req.method === 'HEAD')) {
      if (req.method === 'OPTIONS' || req.method === 'HEAD') {
        res.writeHead(200, {
          DAV: '1, 2',
          'MS-Author-Via': 'DAV',
          Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, MOVE, COPY, LOCK, UNLOCK',
          'Content-Length': '0',
        });
        res.end();
        return;
      }
      const xml = `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:"><D:response><D:href>/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>`;
      res.writeHead(207, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Length': Buffer.byteLength(xml),
      });
      res.end(xml);
      return;
    }

    if (
      url.pathname === '/TeleCloud' ||
      url.pathname.startsWith('/TeleCloud/') ||
      url.pathname === '/dav' ||
      url.pathname.startsWith('/dav/')
    ) {
      if (!this.davServer) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('TeleCloud not signed in');
        return;
      }
      const mountPrefix = url.pathname.startsWith('/TeleCloud') ? '/TeleCloud' : '/dav';
      const subPath = url.pathname.slice(mountPrefix.length) || '/';
      await this.davServer.handleRequest(req, res, subPath, mountPrefix);
      return;
    }

    res.writeHead(404);
    res.end();
  }

  private async ensureStreamableFile(item: DriveItem): Promise<string> {
    if (!this.transport) throw new Error('Not signed in');
    const cacheKey = `stream:${item.id}:${item.updatedAt}`;
    const cachedPath = this.cache.getPath(cacheKey);
    if (cachedPath && fsSync.existsSync(cachedPath)) {
      return cachedPath;
    }

    const existing = this.streamDownloads.get(cacheKey);
    if (existing) return existing;

    const task = (async () => {
      if (!this.transport) throw new Error('Not signed in');
      const sortedChunks = [...item.chunks].sort((a, b) => a.partIndex - b.partIndex);
      const parts: Uint8Array[] = [];
      let totalBytes = 0;
      for (const chunk of sortedChunks) {
        const bytes = await this.transport.downloadFile({ messageId: chunk.messageId });
        parts.push(bytes);
        totalBytes += bytes.byteLength;
      }

      const merged = new Uint8Array(totalBytes);
      let offset = 0;
      for (const part of parts) {
        merged.set(part, offset);
        offset += part.byteLength;
      }

      if (totalBytes <= this.cache.getStats().maxBytes) {
        return await this.cache.putBuffer(cacheKey, merged, 'clean');
      }

      const tmpPath = path.join(os.tmpdir(), `telecloud-stream-${item.id}.bin`);
      await fs.writeFile(tmpPath, merged);
      this.ephemeralStreamFiles.add(tmpPath);
      return tmpPath;
    })().finally(() => {
      this.streamDownloads.delete(cacheKey);
    });

    this.streamDownloads.set(cacheKey, task);
    return task;
  }

  private async pipeFileToResponse(
    res: http.ServerResponse,
    filePath: string,
    opts?: { start: number; end: number },
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        res.off('close', onClose);
        if (err) reject(err);
        else resolve();
      };
      const stream = opts
        ? fsSync.createReadStream(filePath, { start: opts.start, end: opts.end })
        : fsSync.createReadStream(filePath);
      const onClose = () => {
        stream.destroy();
        done();
      };
      res.on('close', onClose);
      stream.on('error', (err) => done(err));
      stream.on('end', () => done());
      stream.pipe(res);
    });
  }

  private async handleStreamRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    itemId: string,
    url: URL,
  ): Promise<void> {
    const queryToken = String(url.searchParams.get('token') ?? '').trim();
    const headerToken = String(req.headers['x-telecloud-token'] ?? '').trim();
    if (queryToken !== this.token && headerToken !== this.token) {
      sendJson(res, 401, { error: 'Missing or invalid stream token' });
      return;
    }
    if (!this.authenticated || !this.transport) {
      sendJson(res, 503, { error: 'TeleCloud daemon not signed in' });
      return;
    }

    const item = this.index.items.find(
      (i) => i.id === itemId && i.type === 'file' && i.trashedAt === null,
    );
    if (!item) {
      sendJson(res, 404, { error: 'File not found' });
      return;
    }
    if (item.isVault) {
      sendJson(res, 403, { error: 'Vault files cannot be streamed over unencrypted HTTP' });
      return;
    }

    const filePath = await this.ensureStreamableFile(item);
    const stat = await fs.stat(filePath);
    const totalSize = stat.size;
    const contentType = item.mimeType || 'application/octet-stream';
    const rangeHeader = req.headers.range;

    if (!rangeHeader) {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': totalSize,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=60',
      });
      if (totalSize === 0) {
        res.end();
        return;
      }
      await this.pipeFileToResponse(res, filePath);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match || (!match[1] && !match[2]) || totalSize === 0) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }

    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : totalSize - 1;
    if (!match[1] && match[2]) {
      // Suffix byte range: bytes=-500
      const suffix = Number(match[2]);
      if (!Number.isFinite(suffix) || suffix <= 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      start = Math.max(0, totalSize - suffix);
      end = totalSize - 1;
    } else if (Number.isFinite(end)) {
      // RFC 7233 §2.1: clamp past-EOF end to totalSize - 1 when start is valid
      end = Math.min(end, totalSize - 1);
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= totalSize ||
      start > end
    ) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Cache-Control': 'private, max-age=60',
    });
    await this.pipeFileToResponse(res, filePath, { start, end });
  }

  private async handleControlApi(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    pathname: string,
    url: URL,
  ): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname.startsWith('/_telecloud/stream/')) {
        const itemId = decodeURIComponent(pathname.slice('/_telecloud/stream/'.length));
        await this.handleStreamRequest(req, res, itemId, url);
        return;
      }

      if (method === 'GET' && pathname === '/_telecloud/status') {
        const mount = await this.mountManager!.getStatus();
        const activePlatform = this.opts.platform ?? process.platform;
        const autostart = await getWindowsAutostartEnabled(
          activePlatform,
          this.opts.execCommand,
        ).catch(() => false);
        const payload: DaemonStatusPayload = {
          authenticated: this.authenticated,
          hasApiCredentials: Boolean(this.opts.apiCredentials?.apiId && this.opts.apiCredentials?.apiHash),
          mode: this.transport?.mode ?? null,
          user: this.user,
          online: this.online,
          syncing: this.syncing,
          lastSyncedAt: this.lastSyncedAt,
          vaultUnlocked: Boolean(this.vaultKey),
          mountVault: this.mountVault,
          autostart,
          autoMount: this.prefs.autoMount,
          preferredDriveLetter: this.prefs.preferredDriveLetter,
          watchFolders: this.watchSync.getStatuses(),
          token: this.token,
          mount,
          cache: this.cache.getStats(),
        };
        sendJson(res, 200, payload);
        return;
      }

      // All mutating Control API endpoints require valid X-TeleCloud-Token
      const reqToken = String(req.headers['x-telecloud-token'] ?? '').trim();
      if (reqToken !== this.token) {
        sendJson(res, 401, { error: 'Missing or invalid X-TeleCloud-Token' });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/prefs') {
        const body = await readJsonBody<{
          autostart?: boolean;
          autoMount?: boolean;
          preferredDriveLetter?: string;
        }>(req);
        const activePlatform = this.opts.platform ?? process.platform;
        let autostart = await getWindowsAutostartEnabled(
          activePlatform,
          this.opts.execCommand,
        ).catch(() => false);

        if (typeof body.autostart === 'boolean') {
          autostart = await setWindowsAutostartEnabled(
            body.autostart,
            this.appExePath,
            activePlatform,
            this.opts.execCommand,
          );
        }

        const nextPrefs: DesktopPrefs = {
          autoMount:
            typeof body.autoMount === 'boolean' ? body.autoMount : this.prefs.autoMount,
          preferredDriveLetter:
            typeof body.preferredDriveLetter === 'string' &&
            /^[A-Z]$/i.test(body.preferredDriveLetter.trim())
              ? body.preferredDriveLetter.trim().toUpperCase()
              : this.prefs.preferredDriveLetter,
          watchFolders: this.prefs.watchFolders ?? [],
        };
        this.prefs = nextPrefs;
        await saveDesktopPrefs(this.prefsFile, nextPrefs);
        sendJson(res, 200, {
          autostart,
          autoMount: nextPrefs.autoMount,
          preferredDriveLetter: nextPrefs.preferredDriveLetter,
        });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/watch') {
        const body = await readJsonBody<{
          action?: 'add' | 'remove' | 'toggle';
          id?: string;
          localPath?: string;
          remoteFolderName?: string;
          enabled?: boolean;
        }>(req);
        const current: WatchFolderConfig[] = [...(this.prefs.watchFolders ?? [])];

        if (body.action === 'add') {
          const rawPath = String(body.localPath ?? '').trim();
          if (!rawPath) {
            sendJson(res, 400, { error: 'Local folder path required' });
            return;
          }
          const resolved = path.resolve(rawPath);
          const resolvedRoot = path.parse(resolved).root;
          if (resolved.toLowerCase() === resolvedRoot.toLowerCase()) {
            sendJson(res, 400, { error: 'Cannot watch an entire drive or filesystem root' });
            return;
          }
          const mountStatus = await this.mountManager?.getStatus();
          if (mountStatus?.mounted && mountStatus.driveLetter) {
            const mountPrefix = `${mountStatus.driveLetter.toLowerCase()}:`;
            if (resolved.toLowerCase().startsWith(mountPrefix)) {
              sendJson(res, 400, { error: 'Cannot watch the TeleCloud virtual drive itself' });
              return;
            }
          }
          const guardedDirs = [
            path.resolve(this.baseDir),
            path.resolve(path.dirname(this.sessionFile)),
            path.resolve(path.dirname(this.prefsFile)),
          ];
          const normResolved = resolved.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
          for (const gDir of guardedDirs) {
            const normGuard = gDir.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
            if (
              normResolved === normGuard ||
              normResolved.startsWith(`${normGuard}/`) ||
              normGuard.startsWith(`${normResolved}/`)
            ) {
              sendJson(res, 400, { error: 'Cannot watch TeleCloud internal app data directory' });
              return;
            }
          }

          let stat: fsSync.Stats;
          try {
            stat = await fs.stat(resolved);
          } catch {
            sendJson(res, 400, { error: `Folder not found: ${resolved}` });
            return;
          }
          if (!stat.isDirectory()) {
            sendJson(res, 400, { error: 'Path must be a directory' });
            return;
          }
          const rawRemoteName =
            String(body.remoteFolderName ?? '').trim() || path.basename(resolved) || 'Backup';
          const remoteName =
            rawRemoteName
              .replace(/[/\\:*?"<>|]/g, '-')
              .replace(/\.\.+/g, '-')
              .replace(/[\x00-\x1f]/g, '')
              .trim() || 'Backup';
          const already = current.find(
            (w) => w.localPath.toLowerCase() === resolved.toLowerCase(),
          );
          if (!already) {
            current.push({
              id: globalThis.crypto.randomUUID(),
              localPath: resolved,
              remoteFolderName: remoteName,
              enabled: true,
            });
          }
        } else if (body.action === 'remove' && body.id) {
          const idx = current.findIndex((w) => w.id === body.id);
          if (idx !== -1) current.splice(idx, 1);
        } else if (body.action === 'toggle' && body.id) {
          const target = current.find((w) => w.id === body.id);
          if (target) {
            target.enabled = typeof body.enabled === 'boolean' ? body.enabled : !target.enabled;
          }
        } else {
          sendJson(res, 400, { error: 'Invalid watch action' });
          return;
        }

        this.prefs = { ...this.prefs, watchFolders: current };
        await saveDesktopPrefs(this.prefsFile, this.prefs);
        await this.watchSync.setFolders(current);
        sendJson(res, 200, { watchFolders: this.watchSync.getStatuses() });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/phone') {
        const body = await readJsonBody<{ phoneNumber?: string }>(req);
        const phone = normalizePhoneNumber(String(body.phoneNumber ?? ''));
        if (!phone) {
          sendJson(res, 400, { error: 'Phone number required' });
          return;
        }
        if (this.pendingAuthTransport) {
          await this.pendingAuthTransport.disconnect().catch(() => {});
        }
        const live = this.createLiveTransport();
        await live.startPhoneAuth(phone);
        this.pendingAuthTransport = live;
        sendJson(res, 200, { step: 'phone_code_required' });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/code') {
        const body = await readJsonBody<{ code?: string }>(req);
        if (!this.pendingAuthTransport) {
          sendJson(res, 400, { error: 'No pending phone authentication' });
          return;
        }
        const resStep = await this.pendingAuthTransport.submitPhoneCode(String(body.code ?? '').trim());
        if (resStep === 'password_required') {
          sendJson(res, 200, { step: 'password_required' });
          return;
        }
        const live = this.pendingAuthTransport;
        this.pendingAuthTransport = null;
        await this.initializeTransport(live, { resetIndex: true });
        await this.persistSession(live.getSessionString());
        sendJson(res, 200, { step: 'authenticated', mode: live.mode, user: this.user });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/password') {
        const body = await readJsonBody<{ password?: string }>(req);
        if (this.pendingQrState?.passwordResolver) {
          const resolvePwd = this.pendingQrState.passwordResolver;
          this.pendingQrState.passwordResolver = null;
          resolvePwd(String(body.password ?? ''));
          if (this.pendingQrState.donePromise) {
            await this.pendingQrState.donePromise;
          }
          if (this.pendingQrState?.status === 'error') {
            sendJson(res, 400, { error: this.pendingQrState.error ?? '2FA failed' });
            return;
          }
          sendJson(res, 200, { step: 'authenticated', mode: this.transport?.mode ?? 'telegram', user: this.user });
          return;
        }
        if (!this.pendingAuthTransport) {
          sendJson(res, 400, { error: 'No pending 2FA authentication' });
          return;
        }
        await this.pendingAuthTransport.submitPassword(String(body.password ?? ''));
        const live = this.pendingAuthTransport;
        this.pendingAuthTransport = null;
        await this.initializeTransport(live, { resetIndex: true });
        await this.persistSession(live.getSessionString());
        sendJson(res, 200, { step: 'authenticated', mode: live.mode, user: this.user });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/session') {
        const body = await readJsonBody<{ session?: string }>(req);
        const sessionStr = String(body.session ?? '').trim();
        if (!sessionStr) {
          sendJson(res, 400, { error: 'Session string required' });
          return;
        }
        const live = this.createLiveTransport();
        await this.initializeTransport(live, { session: sessionStr, resetIndex: true });
        await this.persistSession(live.getSessionString() || sessionStr);
        sendJson(res, 200, { authenticated: true, mode: live.mode, user: this.user });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/qr/start') {
        if (this.pendingAuthTransport) {
          await this.pendingAuthTransport.disconnect().catch(() => {});
        }
        const live = this.createLiveTransport();
        this.pendingAuthTransport = live;
        const qrState = {
          status: 'waiting' as 'waiting' | 'password_required' | 'authenticated' | 'error',
          url: null as string | null,
          error: null as string | null,
          passwordResolver: null as ((pwd: string) => void) | null,
          donePromise: null as Promise<void> | null,
        };
        this.pendingQrState = qrState;

        let resolveFirstUrl: (() => void) | null = null;
        const firstUrlPromise = new Promise<void>((r) => {
          resolveFirstUrl = r;
          setTimeout(r, 300);
        });

        qrState.donePromise = live
          .startQrAuth(
            (qrUrl) => {
              qrState.url = qrUrl;
              if (resolveFirstUrl) {
                resolveFirstUrl();
                resolveFirstUrl = null;
              }
            },
            () =>
              new Promise<string>((resolve) => {
                qrState.status = 'password_required';
                qrState.passwordResolver = resolve;
              }),
          )
          .then(async () => {
            this.pendingAuthTransport = null;
            await this.initializeTransport(live, { resetIndex: true });
            await this.persistSession(live.getSessionString());
            qrState.status = 'authenticated';
          })
          .catch((err) => {
            this.pendingAuthTransport = null;
            qrState.status = 'error';
            qrState.error = err instanceof Error ? err.message : String(err);
            if (resolveFirstUrl) {
              resolveFirstUrl();
              resolveFirstUrl = null;
            }
          });

        await firstUrlPromise;
        sendJson(res, 200, {
          status: qrState.status,
          qrUrl: qrState.url,
          error: qrState.error,
        });
        return;
      }

      if (method === 'GET' && pathname === '/_telecloud/auth/qr/status') {
        const s = this.pendingQrState;
        sendJson(res, 200, {
          status: s?.status ?? 'idle',
          qrUrl: s?.url ?? null,
          error: s?.error ?? null,
          user: s?.status === 'authenticated' ? this.user : null,
        });
        return;
      }

      if (method === 'GET' && pathname === '/_telecloud/bridge/index') {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        if (url.searchParams.get('refresh') === '1') {
          await this.pullAndMerge();
        }
        sendJson(res, 200, { index: this.index, user: this.user, mode: this.transport.mode });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/bridge/index/save') {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        const body = await readJsonBody<{ index?: TeleCloudIndex }>(req);
        if (!body.index) {
          sendJson(res, 400, { error: 'index payload required' });
          return;
        }
        this.index = mergeIndexes(this.index, body.index);
        if (body.index.vaultConfig && !this.index.vaultConfig) {
          this.index = { ...this.index, vaultConfig: body.index.vaultConfig };
        }
        await this.pullMergePush();
        sendJson(res, 200, { ok: true, updatedAt: this.index.updatedAt });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/bridge/upload') {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        const data = await readRawBody(req);
        const filename = decodeURIComponent(String(req.headers['x-filename'] ?? 'file.bin'));
        const caption = decodeURIComponent(String(req.headers['x-caption'] ?? ''));
        const uploaded = await this.transport.uploadFile({ data, filename, caption });
        sendJson(res, 200, uploaded);
        return;
      }

      if (method === 'GET' && pathname.startsWith('/_telecloud/bridge/download/')) {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        const msgId = Number(pathname.slice('/_telecloud/bridge/download/'.length));
        if (!Number.isFinite(msgId) || msgId <= 0) {
          sendJson(res, 400, { error: 'Invalid messageId' });
          return;
        }
        const bytes = await this.transport.downloadFile({ messageId: msgId });
        const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': buf.byteLength,
        });
        res.end(buf);
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/bridge/delete') {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        const body = await readJsonBody<{ messageIds?: number[] }>(req);
        const ids = Array.isArray(body.messageIds) ? body.messageIds.map(Number).filter(Number.isFinite) : [];
        if (ids.length > 0) {
          await this.transport.deleteMessages(ids);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'GET' && pathname === '/_telecloud/bridge/messages') {
        if (!this.authenticated || !this.transport) {
          sendJson(res, 401, { error: 'Daemon not authenticated' });
          return;
        }
        const messages = await this.transport.listChannelMessages();
        sendJson(res, 200, { messages });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/auth/logout') {
        this.watchSync.stopAll();
        await this.cleanupEphemeralStreams();
        await this.davServer?.flushPendingWrites().catch(() => {});
        await this.mountManager?.unmount().catch(() => {});
        if (this.transport) {
          await this.transport.disconnect().catch(() => {});
          this.transport = null;
        }
        if (this.pendingAuthTransport) {
          await this.pendingAuthTransport.disconnect().catch(() => {});
          this.pendingAuthTransport = null;
        }
        this.pendingQrState = null;
        await this.deleteSavedSession();
        await this.cache.clearClean();
        this.davServer = null;
        this.authenticated = false;
        this.user = null;
        this.vaultKey = null;
        this.mountVault = false;
        this.index = createEmptyIndex(this.opts.deviceId ?? `desktop-${os.hostname()}`);
        sendJson(res, 200, { authenticated: false });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/login/demo') {
        if (this.authenticated && this.transport?.mode === 'telegram') {
          sendJson(res, 409, { error: 'Real Telegram session is active' });
          return;
        }
        const demo = new MockTelegramTransport({ seedDemoFiles: true });
        await this.initializeTransport(demo);
        sendJson(res, 200, { authenticated: true, mode: 'demo', user: this.user });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/mount') {
        const body = await readJsonBody<{ driveLetter?: string }>(req);
        const status = await this.mountManager!.mount(body.driveLetter);
        sendJson(res, 200, status);
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/unmount') {
        const status = await this.mountManager!.unmount();
        sendJson(res, 200, status);
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/cache/limit') {
        const body = await readJsonBody<{ maxBytes?: number }>(req);
        if (typeof body.maxBytes !== 'number' || body.maxBytes <= 0) {
          sendJson(res, 400, { error: 'maxBytes must be a positive number' });
          return;
        }
        await this.cache.setMaxBytes(body.maxBytes);
        sendJson(res, 200, this.cache.getStats());
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/cache/clear') {
        const cleared = await this.cache.clearClean();
        sendJson(res, 200, { cleared, cache: this.cache.getStats() });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/vault/mount') {
        const body = await readJsonBody<{ enabled?: boolean; password?: string }>(req);
        if (!body.enabled) {
          try {
            await this.davServer?.flushPendingWrites();
          } finally {
            this.mountVault = false;
            this.vaultKey = null;
            this.davServer?.clearVaultMetaCache();
          }
          sendJson(res, 200, { vaultUnlocked: false, mountVault: false });
          return;
        }
        if (!this.index.vaultConfig) {
          sendJson(res, 400, { error: 'Vault not configured yet' });
          return;
        }
        if (!body.password) {
          sendJson(res, 400, { error: 'Vault password required' });
          return;
        }
        this.vaultKey = await unlockVault(body.password, this.index.vaultConfig);
        this.mountVault = true;
        sendJson(res, 200, { vaultUnlocked: true, mountVault: true });
        return;
      }

      if (method === 'POST' && pathname === '/_telecloud/sync') {
        await this.pullMergePush();
        sendJson(res, 200, { lastSyncedAt: this.lastSyncedAt, itemCount: this.index.items.length });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
