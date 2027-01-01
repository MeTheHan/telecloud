import * as crypto from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { DriveItem, TeleCloudIndex, TelegramTransport } from '../../src/types/drive';
import { upsertItem } from '../../src/lib/indexSync';

export interface WatchFolderConfig {
  id: string;
  localPath: string;
  remoteFolderName: string;
  enabled: boolean;
}

export interface WatchFolderRuntimeStatus extends WatchFolderConfig {
  syncedCount: number;
  lastSyncedAt: number | null;
  lastError: string | null;
}

interface SyncedFileRecord {
  mtimeMs: number;
  size: number;
  itemId: string;
}

type WatchStateMap = Record<string, SyncedFileRecord>;

const BACKUPS_ROOT_NAME = 'Yedekler';
const MAX_WATCH_FILE_BYTES = 1900 * 1024 * 1024; // 1.9 GB single-chunk safety cap

const IGNORED_NAMES = new Set([
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  '.git',
  'node_modules',
  '.svn',
  '.hg',
]);

export function isIgnoredWatchEntry(relPath: string): boolean {
  const parts = relPath.replaceAll('\\', '/').split('/').filter(Boolean);
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (IGNORED_NAMES.has(lower)) return true;
    if (lower.startsWith('~$')) return true;
    if (
      lower.endsWith('.tmp') ||
      lower.endsWith('.part') ||
      lower.endsWith('.crdownload') ||
      lower.endsWith('.swp')
    ) {
      return true;
    }
  }
  return false;
}

function guessMime(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    zip: 'application/zip',
    csv: 'text/csv',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/typescript',
  };
  return map[ext] ?? 'application/octet-stream';
}

export interface WatchSyncOptions {
  stateFile: string;
  debounceMs?: number;
  getTransport: () => TelegramTransport | null;
  getIndex: () => TeleCloudIndex;
  setIndex: (next: TeleCloudIndex) => void;
  isOnline: () => boolean;
  onMutated: () => Promise<void>;
}

export class WatchSyncManager {
  private readonly opts: WatchSyncOptions;
  private readonly debounceMs: number;
  private configs: WatchFolderConfig[] = [];
  private state: WatchStateMap = {};
  private runtime = new Map<string, { syncedCount: number; lastSyncedAt: number | null; lastError: string | null }>();
  private watchers = new Map<string, fsSync.FSWatcher>();
  private pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private scanPromises = new Set<Promise<void>>();
  private uploadChain: Promise<void> = Promise.resolve();
  private stateLoaded = false;
  private stopped = false;

  constructor(opts: WatchSyncOptions) {
    this.opts = opts;
    this.debounceMs = opts.debounceMs ?? 1500;
  }

  private async ensureStateLoaded(): Promise<void> {
    if (this.stateLoaded) return;
    this.stateLoaded = true;
    try {
      const raw = await fs.readFile(this.opts.stateFile, 'utf8');
      const parsed = JSON.parse(raw) as WatchStateMap;
      if (parsed && typeof parsed === 'object') {
        this.state = parsed;
      }
    } catch {
      this.state = {};
    }
  }

  private async persistState(): Promise<void> {
    await fs.mkdir(path.dirname(this.opts.stateFile), { recursive: true });
    const tmp = `${this.opts.stateFile}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    await fs.rename(tmp, this.opts.stateFile);
  }

  async setFolders(folders: WatchFolderConfig[]): Promise<void> {
    await this.ensureStateLoaded();
    this.stopped = false;
    this.configs = folders.map((f) => ({ ...f }));

    // Close watchers and pending debounce timers that are no longer present or disabled
    const activeIds = new Set(this.configs.filter((c) => c.enabled).map((c) => c.id));
    for (const [id, watcher] of this.watchers.entries()) {
      if (!activeIds.has(id)) {
        try {
          watcher.close();
        } catch {
          // ignore
        }
        this.watchers.delete(id);
      }
    }
    for (const [timerKey, timer] of this.pendingTimers.entries()) {
      const folderId = timerKey.split('::')[0];
      if (!activeIds.has(folderId)) {
        clearTimeout(timer);
        this.pendingTimers.delete(timerKey);
      }
    }

    for (const cfg of this.configs) {
      if (!this.runtime.has(cfg.id)) {
        const existingCount = Object.keys(this.state).filter((k) =>
          k.startsWith(`${cfg.id}::`),
        ).length;
        this.runtime.set(cfg.id, {
          syncedCount: existingCount,
          lastSyncedAt: null,
          lastError: null,
        });
      }
      if (cfg.enabled) {
        this.startWatcherFor(cfg);
        const scanPromise = this.scanFolder(cfg)
          .catch((err) => {
            const rt = this.runtime.get(cfg.id);
            if (rt) rt.lastError = err instanceof Error ? err.message : String(err);
          })
          .finally(() => {
            this.scanPromises.delete(scanPromise);
          });
        this.scanPromises.add(scanPromise);
      }
    }
  }

  getStatuses(): WatchFolderRuntimeStatus[] {
    return this.configs.map((cfg) => {
      const rt = this.runtime.get(cfg.id) ?? {
        syncedCount: 0,
        lastSyncedAt: null,
        lastError: null,
      };
      return {
        ...cfg,
        syncedCount: rt.syncedCount,
        lastSyncedAt: rt.lastSyncedAt,
        lastError: rt.lastError,
      };
    });
  }

  async flush(): Promise<void> {
    while (this.scanPromises.size > 0) {
      await Promise.all(Array.from(this.scanPromises));
    }
    await this.uploadChain;
  }

  stopAll(): void {
    this.stopped = true;
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
    }
    this.watchers.clear();
  }

  private startWatcherFor(cfg: WatchFolderConfig): void {
    if (this.watchers.has(cfg.id)) return;
    if (!fsSync.existsSync(cfg.localPath)) {
      const rt = this.runtime.get(cfg.id);
      if (rt) rt.lastError = `Folder not found: ${cfg.localPath}`;
      return;
    }

    const onEvent = (_eventType: string, filename: string | Buffer | null) => {
      if (this.stopped || !filename) return;
      const rel = String(filename).replaceAll('\\', '/');
      if (!rel || isIgnoredWatchEntry(rel)) return;
      const timerKey = `${cfg.id}::${rel}`;
      const existing = this.pendingTimers.get(timerKey);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        this.pendingTimers.delete(timerKey);
        this.enqueueFileSync(cfg, rel);
      }, this.debounceMs);
      this.pendingTimers.set(timerKey, timer);
    };

    try {
      const watcher = fsSync.watch(cfg.localPath, { recursive: true }, onEvent);
      watcher.on('error', (err) => {
        const rt = this.runtime.get(cfg.id);
        if (rt) rt.lastError = err.message;
      });
      this.watchers.set(cfg.id, watcher);
    } catch {
      try {
        const watcher = fsSync.watch(cfg.localPath, onEvent);
        this.watchers.set(cfg.id, watcher);
      } catch (err) {
        const rt = this.runtime.get(cfg.id);
        if (rt) rt.lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  async scanFolder(cfg: WatchFolderConfig): Promise<void> {
    await this.ensureStateLoaded();
    if (this.stopped || !cfg.enabled) return;
    const files: string[] = [];

    const walk = async (dir: string, relPrefix: string) => {
      let entries: fsSync.Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (isIgnoredWatchEntry(rel)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full, rel);
        } else if (entry.isFile()) {
          files.push(rel);
        }
      }
    };

    await walk(cfg.localPath, '');
    for (const rel of files) {
      this.enqueueFileSync(cfg, rel);
    }
    await this.uploadChain;
  }

  private enqueueFileSync(cfg: WatchFolderConfig, relPath: string): void {
    const cfgId = cfg.id;
    const task = async () => {
      if (this.stopped || !this.opts.isOnline()) return;
      const liveCfg = this.configs.find((c) => c.id === cfgId && c.enabled);
      if (!liveCfg) return;
      const transport = this.opts.getTransport();
      if (!transport) return;

      const safeSegments = relPath.replaceAll('\\', '/').split('/').filter(Boolean);
      if (
        safeSegments.length === 0 ||
        safeSegments.some((seg) => seg === '.' || seg === '..' || seg.includes(':') || seg.includes('\0'))
      ) {
        // Reject path traversal or invalid segments outside the watched root
        return;
      }
      const fullPath = path.join(liveCfg.localPath, ...safeSegments);

      let stat: fsSync.Stats;
      try {
        stat = await fs.lstat(fullPath);
      } catch {
        // File was deleted locally -> backup-only mode NEVER deletes remote files!
        return;
      }
      if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_WATCH_FILE_BYTES) return;

      const stateKey = `${liveCfg.id}::${relPath}`;
      const prev = this.state[stateKey];
      if (prev && Math.abs(prev.mtimeMs - stat.mtimeMs) < 2 && prev.size === stat.size) {
        return;
      }

      const raw = await fs.readFile(fullPath);
      const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      const sha256 = crypto.createHash('sha256').update(raw).digest('hex');

      const segments = relPath.split('/').filter(Boolean);
      const fileName = segments.pop();
      if (!fileName) return;

      const parentId = this.ensureRemoteFolderChain([
        BACKUPS_ROOT_NAME,
        liveCfg.remoteFolderName,
        ...segments,
      ]);

      const now = Date.now();
      const index = this.opts.getIndex();
      const existingItem =
        (prev ? index.items.find((i) => i.id === prev.itemId && i.trashedAt === null) : undefined) ??
        index.items.find(
          (i) =>
            i.type === 'file' &&
            !i.isVault &&
            i.trashedAt === null &&
            i.parentId === parentId &&
            i.name === fileName,
        );

      const itemId = existingItem?.id ?? globalThis.crypto.randomUUID();
      const mimeType = guessMime(fileName);
      const caption = JSON.stringify({
        tc: 1,
        id: itemId,
        pid: parentId,
        name: fileName,
        part: 0,
        total: 1,
        mime: mimeType,
      });

      const uploaded = await transport.uploadFile({
        data: bytes,
        filename: fileName,
        caption,
      });

      const nextItem: DriveItem = {
        id: itemId,
        type: 'file',
        name: fileName,
        parentId,
        size: bytes.byteLength,
        mimeType,
        createdAt: existingItem?.createdAt ?? now,
        updatedAt: now,
        trashedAt: null,
        starred: existingItem?.starred ?? false,
        isVault: false,
        encryptedMeta: null,
        chunks: [{ messageId: uploaded.messageId, size: uploaded.size, partIndex: 0 }],
        tags: existingItem?.tags,
        sha256,
      };

      const nextIndex = upsertItem(this.opts.getIndex(), nextItem, now);
      this.opts.setIndex(nextIndex);
      await this.opts.onMutated();

      this.state[stateKey] = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        itemId,
      };
      await this.persistState();

      const syncedCount = Object.keys(this.state).filter((k) =>
        k.startsWith(`${cfg.id}::`),
      ).length;
      this.runtime.set(cfg.id, {
        syncedCount,
        lastSyncedAt: Date.now(),
        lastError: null,
      });
    };

    this.uploadChain = this.uploadChain.then(
      () => task().catch((err) => {
        const rt = this.runtime.get(cfg.id);
        if (rt) rt.lastError = err instanceof Error ? err.message : String(err);
      }),
      () => task().catch((err) => {
        const rt = this.runtime.get(cfg.id);
        if (rt) rt.lastError = err instanceof Error ? err.message : String(err);
      }),
    );
  }

  private ensureRemoteFolderChain(folderNames: string[]): string {
    let parentId = 'root';
    let index = this.opts.getIndex();
    const now = Date.now();

    for (const name of folderNames) {
      const clean = name.trim();
      if (!clean) continue;
      const existing = index.items.find(
        (i) =>
          i.type === 'folder' &&
          !i.isVault &&
          i.trashedAt === null &&
          i.parentId === parentId &&
          i.name === clean,
      );
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const id = globalThis.crypto.randomUUID();
      const folderItem: DriveItem = {
        id,
        type: 'folder',
        name: clean,
        parentId,
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now,
        updatedAt: now,
        trashedAt: null,
        starred: false,
        isVault: false,
        encryptedMeta: null,
        chunks: [],
      };
      index = upsertItem(index, folderItem, now);
      this.opts.setIndex(index);
      parentId = id;
    }

    return parentId;
  }
}
