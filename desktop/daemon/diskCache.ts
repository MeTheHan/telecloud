import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export type CacheEntryState = 'clean' | 'dirty' | 'uploading';

export interface CacheStats {
  usedBytes: number;
  maxBytes: number;
  entryCount: number;
  dirtyCount: number;
}

interface CacheEntryMeta {
  key: string;
  fileName: string;
  size: number;
  state: CacheEntryState;
  lastAccessedAt: number;
  pinnedActive: boolean;
}

const DEFAULT_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const MANIFEST_NAME = 'cache-meta.json';

function keyToFileName(key: string): string {
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  return `${hash}.bin`;
}

export class LocalDiskCache {
  private readonly cacheDir: string;
  private maxBytes: number;
  private entries = new Map<string, CacheEntryMeta>();
  private accessTick = 0;
  private manifestChain: Promise<void> = Promise.resolve();

  constructor(cacheDir: string, maxBytes: number = DEFAULT_MAX_BYTES) {
    this.cacheDir = cacheDir;
    this.maxBytes = maxBytes;
  }

  private nextTimestamp(): number {
    this.accessTick++;
    return Date.now() * 1000 + (this.accessTick % 1000);
  }

  async init(): Promise<void> {
    await fs.mkdir(this.cacheDir, { recursive: true });
    try {
      const raw = await fs.readFile(path.join(this.cacheDir, MANIFEST_NAME), 'utf8');
      const parsed = JSON.parse(raw) as CacheEntryMeta[];
      for (const entry of parsed) {
        const fullPath = path.join(this.cacheDir, entry.fileName);
        try {
          const stat = await fs.stat(fullPath);
          this.entries.set(entry.key, {
            ...entry,
            size: stat.size,
            pinnedActive: false,
          });
        } catch {
          // File disappeared on disk; skip stale manifest entry
        }
      }
    } catch {
      // Fresh cache directory
    }
  }

  private async persistManifest(): Promise<void> {
    const run = async () => {
      const serializable = Array.from(this.entries.values()).map((e) => ({
        ...e,
        pinnedActive: false,
      }));
      const target = path.join(this.cacheDir, MANIFEST_NAME);
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(serializable), 'utf8');
      await fs.rename(tmp, target);
    };
    this.manifestChain = this.manifestChain.then(run, run);
    await this.manifestChain;
  }

  listDirtyKeys(): string[] {
    const dirty: string[] = [];
    for (const entry of this.entries.values()) {
      if (entry.state === 'dirty' || entry.state === 'uploading') {
        dirty.push(entry.key);
      }
    }
    return dirty;
  }

  async setMaxBytes(maxBytes: number): Promise<void> {
    this.maxBytes = Math.max(64 * 1024 * 1024, maxBytes);
    await this.evictIfNeeded();
  }

  async putBuffer(
    key: string,
    data: Uint8Array,
    state: CacheEntryState,
    opts: { pinnedActive?: boolean } = {},
  ): Promise<string> {
    await fs.mkdir(this.cacheDir, { recursive: true });
    const fileName = keyToFileName(key);
    const fullPath = path.join(this.cacheDir, fileName);
    await fs.writeFile(fullPath, data);

    this.entries.set(key, {
      key,
      fileName,
      size: data.byteLength,
      state,
      lastAccessedAt: this.nextTimestamp(),
      pinnedActive: Boolean(opts.pinnedActive),
    });

    await this.evictIfNeeded(key);
    await this.persistManifest();
    return fullPath;
  }

  setPinned(key: string, pinned: boolean): void {
    const entry = this.entries.get(key);
    if (entry) {
      entry.pinnedActive = pinned;
      entry.lastAccessedAt = this.nextTimestamp();
    }
  }

  async markState(key: string, state: CacheEntryState): Promise<void> {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.state = state;
    entry.lastAccessedAt = this.nextTimestamp();
    if (state === 'clean') {
      await this.evictIfNeeded();
    }
    await this.persistManifest();
  }

  getPath(key: string): string | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    entry.lastAccessedAt = this.nextTimestamp();
    return path.join(this.cacheDir, entry.fileName);
  }

  async readBuffer(key: string): Promise<Uint8Array | null> {
    const filePath = this.getPath(key);
    if (!filePath) return null;
    try {
      const buf = await fs.readFile(filePath);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const entry = this.entries.get(key);
      if (code === 'ENOENT' && entry && entry.state === 'clean') {
        this.entries.delete(key);
      }
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    try {
      await fs.unlink(path.join(this.cacheDir, entry.fileName));
    } catch {
      // ignore missing file
    }
    await this.persistManifest();
  }

  async evictIfNeeded(excludeKey?: string): Promise<string[]> {
    const evicted: string[] = [];
    let used = this.getTotalBytes();
    if (used <= this.maxBytes) return evicted;

    const candidates = Array.from(this.entries.values())
      .filter((e) => e.state === 'clean' && !e.pinnedActive && e.key !== excludeKey)
      .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

    for (const candidate of candidates) {
      if (used <= this.maxBytes) break;
      this.entries.delete(candidate.key);
      try {
        await fs.unlink(path.join(this.cacheDir, candidate.fileName));
      } catch {
        // ignore
      }
      used -= candidate.size;
      evicted.push(candidate.key);
    }

    if (evicted.length > 0) {
      await this.persistManifest();
    }
    return evicted;
  }

  async clearClean(): Promise<number> {
    let removed = 0;
    for (const entry of Array.from(this.entries.values())) {
      if (entry.state !== 'clean' || entry.pinnedActive) continue;
      this.entries.delete(entry.key);
      try {
        await fs.unlink(path.join(this.cacheDir, entry.fileName));
      } catch {
        // ignore
      }
      removed++;
    }
    if (removed > 0) {
      await this.persistManifest();
    }
    return removed;
  }

  private getTotalBytes(): number {
    let sum = 0;
    for (const entry of this.entries.values()) {
      sum += entry.size;
    }
    return sum;
  }

  getStats(): CacheStats {
    let usedBytes = 0;
    let dirtyCount = 0;
    for (const entry of this.entries.values()) {
      usedBytes += entry.size;
      if (entry.state === 'dirty' || entry.state === 'uploading') {
        dirtyCount++;
      }
    }
    return {
      usedBytes,
      maxBytes: this.maxBytes,
      entryCount: this.entries.size,
      dirtyCount,
    };
  }
}
