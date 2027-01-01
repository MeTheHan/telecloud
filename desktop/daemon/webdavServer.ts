import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
  DriveChunk,
  DriveItem,
  TeleCloudIndex,
  TelegramTransport,
} from '../../src/types/drive';
import {
  decryptVaultBuffer,
  decryptVaultMetadata,
  encryptVaultBuffer,
  encryptVaultMetadata,
  type VaultItemMetadata,
} from '../../src/lib/crypto';
import {
  moveItem,
  serializeCaption,
  trashItem,
  upsertItem,
} from '../../src/lib/indexSync';
import { CHUNK_SIZE_BYTES } from '../../src/lib/transferQueue';
import type { LocalDiskCache } from './diskCache';
import { isOsJunkPath } from './osJunkFilter';
import {
  VIRTUAL_FREE_SPACE_BYTES,
  buildLockXml,
  buildMultiStatusXml,
  encodeHref,
  type DavResourceEntry,
} from './webdavXml';

export { VIRTUAL_FREE_SPACE_BYTES };

const VAULT_ROOT_SEGMENT = 'Kasa';

export interface WebDavVaultState {
  unlocked: boolean;
  mountVault: boolean;
  vaultKey: CryptoKey | null;
}

export interface WebDavServerOptions {
  getIndex: () => TeleCloudIndex;
  setIndex: (next: TeleCloudIndex) => void;
  transport: TelegramTransport;
  cache: LocalDiskCache;
  isOnline: () => boolean;
  getVaultState: () => WebDavVaultState;
  onMutated?: () => Promise<void> | void;
  flushDebounceMs?: number;
}

interface PendingWrite {
  itemId: string;
  isVault: boolean;
  name: string;
  mimeType: string;
  parentId: string;
  plainSize: number;
  generation: number;
  timer: ReturnType<typeof setTimeout> | null;
  lockedByToken: string | null;
  flushingPromise: Promise<void> | null;
}

interface ResolvedNode {
  kind: 'root' | 'vault_root' | 'item';
  item?: DriveItem;
  isVault: boolean;
  segments: string[];
  displayName: string;
  mimeType: string;
}

function readRequestBody(req: IncomingMessage): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      resolve(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    });
    req.on('error', reject);
  });
}

function guessMimeType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  return 'application/octet-stream';
}

function normalizeSegments(subPath: string): string[] {
  return subPath
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
}

export class TeleCloudWebDavServer {
  private readonly opts: WebDavServerOptions;
  private readonly locks = new Map<string, { pathKey: string; token: string }>();
  private readonly pathLocks = new Map<string, string>();
  private readonly junkFiles = new Map<string, Uint8Array>();
  private readonly pendingWrites = new Map<string, PendingWrite>();
  private readonly vaultMetaCache = new Map<string, VaultItemMetadata>();

  constructor(opts: WebDavServerOptions) {
    this.opts = opts;
  }

  clearVaultMetaCache(): void {
    this.vaultMetaCache.clear();
  }

  async recoverDirtyEntries(): Promise<void> {
    const dirtyKeys = this.opts.cache.listDirtyKeys();
    const index = this.opts.getIndex();
    for (const itemId of dirtyKeys) {
      const item = index.items.find((i) => i.id === itemId && i.trashedAt === null && i.type === 'file');
      if (!item || this.pendingWrites.has(itemId)) continue;
      const meta = await this.resolveVaultMeta(item);
      this.pendingWrites.set(itemId, {
        itemId,
        isVault: item.isVault,
        name: meta.name,
        mimeType: meta.mimeType,
        parentId: item.parentId,
        plainSize: item.size,
        generation: 1,
        timer: null,
        lockedByToken: null,
        flushingPromise: null,
      });
      this.scheduleFlush(itemId, false);
    }
  }

  private async resolveVaultMeta(item: DriveItem): Promise<VaultItemMetadata> {
    if (!item.isVault) {
      return { name: item.name, mimeType: item.mimeType };
    }
    const cached = this.vaultMetaCache.get(item.id);
    if (cached) return cached;
    const { vaultKey } = this.opts.getVaultState();
    if (vaultKey && item.encryptedMeta) {
      try {
        const meta = await decryptVaultMetadata(vaultKey, item.encryptedMeta);
        this.vaultMetaCache.set(item.id, meta);
        return meta;
      } catch {
        // fallback below
      }
    }
    return { name: item.name, mimeType: item.mimeType };
  }

  private async resolvePath(segments: string[]): Promise<ResolvedNode | null> {
    if (segments.length === 0) {
      return {
        kind: 'root',
        isVault: false,
        segments: [],
        displayName: 'TeleCloud',
        mimeType: 'inode/directory',
      };
    }

    const vaultState = this.opts.getVaultState();
    const vaultVisible = vaultState.unlocked && vaultState.mountVault && Boolean(vaultState.vaultKey);
    const isVaultPath = vaultVisible && segments[0] === VAULT_ROOT_SEGMENT;

    if (isVaultPath && segments.length === 1) {
      return {
        kind: 'vault_root',
        isVault: true,
        segments: [VAULT_ROOT_SEGMENT],
        displayName: VAULT_ROOT_SEGMENT,
        mimeType: 'inode/directory',
      };
    }

    const index = this.opts.getIndex();
    const walkSegments = isVaultPath ? segments.slice(1) : segments;
    let parentId = 'root';
    let current: DriveItem | null = null;
    let currentMeta: VaultItemMetadata = { name: '', mimeType: 'application/octet-stream' };

    for (const seg of walkSegments) {
      const candidates = index.items.filter(
        (i) => i.trashedAt === null && i.isVault === isVaultPath && i.parentId === parentId,
      );
      let matched: DriveItem | null = null;
      for (const candidate of candidates) {
        const meta = await this.resolveVaultMeta(candidate);
        if (meta.name === seg) {
          matched = candidate;
          currentMeta = meta;
          break;
        }
      }
      if (!matched) return null;
      current = matched;
      parentId = matched.id;
    }

    if (!current) return null;
    return {
      kind: 'item',
      item: current,
      isVault: isVaultPath,
      segments,
      displayName: currentMeta.name,
      mimeType: currentMeta.mimeType,
    };
  }

  private async listChildren(node: ResolvedNode, mountPrefix: string): Promise<DavResourceEntry[]> {
    const index = this.opts.getIndex();
    const entries: DavResourceEntry[] = [];
    const vaultState = this.opts.getVaultState();
    const vaultVisible = vaultState.unlocked && vaultState.mountVault && Boolean(vaultState.vaultKey);

    if (node.kind === 'root' && vaultVisible) {
      entries.push({
        href: encodeHref([VAULT_ROOT_SEGMENT], true, mountPrefix),
        displayName: VAULT_ROOT_SEGMENT,
        isCollection: true,
        size: 0,
        createdAt: index.updatedAt,
        updatedAt: index.updatedAt,
        etag: 'vault-root',
        mimeType: 'inode/directory',
      });
    }

    const parentId = node.kind === 'item' ? node.item!.id : 'root';
    const targetVault = node.kind === 'vault_root' ? true : node.isVault;

    const children = index.items.filter(
      (i) => i.trashedAt === null && i.isVault === targetVault && i.parentId === parentId,
    );

    for (const child of children) {
      const meta = await this.resolveVaultMeta(child);
      const childSegments = [...node.segments, meta.name];
      const pending = this.pendingWrites.get(child.id);
      entries.push({
        href: encodeHref(childSegments, child.type === 'folder', mountPrefix),
        displayName: meta.name,
        isCollection: child.type === 'folder',
        size: pending ? pending.plainSize : child.size,
        createdAt: child.createdAt,
        updatedAt: child.updatedAt,
        etag: `${child.id}-${child.updatedAt}`,
        mimeType: meta.mimeType,
      });
    }

    return entries;
  }

  private async loadPlainBytes(item: DriveItem): Promise<Uint8Array> {
    const { vaultKey } = this.opts.getVaultState();

    // Check SSD cache first (Vault items are always TCV1-encrypted on disk)
    const cached = await this.opts.cache.readBuffer(item.id);
    if (cached) {
      if (item.isVault) {
        if (!vaultKey) throw new Error('Vault locked');
        return decryptVaultBuffer(vaultKey, cached);
      }
      return cached;
    }

    if (item.chunks.length === 0) {
      return new Uint8Array(0);
    }

    // Download chunks from Telegram and store into SSD cache
    const sorted = [...item.chunks].sort((a, b) => a.partIndex - b.partIndex);
    const parts: Uint8Array[] = [];
    for (const chunk of sorted) {
      parts.push(await this.opts.transport.downloadFile({ messageId: chunk.messageId }));
    }
    const total = parts.reduce((s, p) => s + p.byteLength, 0);
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      combined.set(p, offset);
      offset += p.byteLength;
    }

    await this.opts.cache.putBuffer(item.id, combined, 'clean', { pinnedActive: true });
    this.opts.cache.setPinned(item.id, false);

    if (item.isVault) {
      if (!vaultKey) throw new Error('Vault locked');
      return decryptVaultBuffer(vaultKey, combined);
    }
    return combined;
  }

  private scheduleFlush(itemId: string, immediate: boolean): void {
    const pending = this.pendingWrites.get(itemId);
    if (!pending) return;
    if (pending.timer) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    if (immediate) {
      void this.flushItem(itemId);
      return;
    }
    const delay = this.opts.flushDebounceMs ?? 400;
    pending.timer = setTimeout(() => {
      void this.flushItem(itemId);
    }, delay);
  }

  private async flushItem(itemId: string): Promise<void> {
    const pending = this.pendingWrites.get(itemId);
    if (!pending) return;
    if (pending.timer) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    if (pending.flushingPromise) {
      await pending.flushingPromise;
      if (this.pendingWrites.has(itemId)) {
        await this.flushItem(itemId);
      }
      return;
    }

    const doFlush = async () => {
      while (true) {
        const currentPending = this.pendingWrites.get(itemId);
        if (!currentPending) return;
        const flushingGen = currentPending.generation;

        const diskBytes = await this.opts.cache.readBuffer(itemId);
        if (!diskBytes) return;

        await this.opts.cache.markState(itemId, 'uploading');
        const existing = this.opts.getIndex().items.find((i) => i.id === itemId);
        const oldMessageIds = existing ? existing.chunks.map((c) => c.messageId) : [];

        const totalParts = Math.max(1, Math.ceil(diskBytes.byteLength / CHUNK_SIZE_BYTES));
        const newChunks: DriveChunk[] = [];

        for (let part = 0; part < totalParts; part++) {
          const start = part * CHUNK_SIZE_BYTES;
          const end = Math.min(start + CHUNK_SIZE_BYTES, diskBytes.byteLength);
          const slice = diskBytes.subarray(start, end);
          const caption = currentPending.isVault
            ? serializeCaption({ tc: 1, id: itemId, vault: 1, part, total: totalParts })
            : serializeCaption({
                tc: 1,
                id: itemId,
                pid: currentPending.parentId,
                name: currentPending.name,
                part,
                total: totalParts,
                mime: currentPending.mimeType,
              });
          const filename = currentPending.isVault
            ? `${itemId}.part${part}.tcv1`
            : totalParts > 1
              ? `${currentPending.name}.part${part + 1}`
              : currentPending.name;

          const uploaded = await this.opts.transport.uploadFile({
            data: slice,
            filename,
            caption,
          });
          newChunks.push({ messageId: uploaded.messageId, size: uploaded.size, partIndex: part });
        }

        const now = Date.now();
        const currentItem = this.opts.getIndex().items.find((i) => i.id === itemId);
        if (currentItem) {
          const updated: DriveItem = {
            ...currentItem,
            size: currentPending.plainSize,
            updatedAt: now,
            chunks: newChunks,
          };
          this.opts.setIndex(upsertItem(this.opts.getIndex(), updated, now));
          await this.opts.onMutated?.();
        }

        // Reference-checked orphan deletion: never delete chunks still referenced by another item (e.g. COPY)
        if (oldMessageIds.length > 0) {
          const stillReferenced = new Set<number>();
          for (const other of this.opts.getIndex().items) {
            for (const c of other.chunks) {
              stillReferenced.add(c.messageId);
            }
          }
          const orphanedIds = oldMessageIds.filter((id) => !stillReferenced.has(id));
          if (orphanedIds.length > 0) {
            await this.opts.transport.deleteMessages(orphanedIds).catch(() => {});
          }
        }

        const latest = this.pendingWrites.get(itemId);
        if (!latest || latest.generation === flushingGen) {
          await this.opts.cache.markState(itemId, 'clean');
          this.pendingWrites.delete(itemId);
          return;
        }
        // A newer PUT arrived while this upload was in flight -> loop immediately and upload latest!
      }
    };

    pending.flushingPromise = doFlush().finally(() => {
      const latest = this.pendingWrites.get(itemId);
      if (latest) latest.flushingPromise = null;
    });
    await pending.flushingPromise;
  }

  async flushPendingWrites(): Promise<void> {
    const ids = Array.from(this.pendingWrites.keys());
    for (const id of ids) {
      await this.flushItem(id);
    }
  }

  async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    subPath: string,
    mountPrefix: string = '/dav',
  ): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const pathKey = '/' + normalizeSegments(subPath).join('/');

    try {
      // Absorb OS junk files strictly in memory so they never touch Telegram
      if (isOsJunkPath(pathKey)) {
        await this.handleJunkRequest(method, req, res, pathKey);
        return;
      }

      if (method === 'OPTIONS') {
        res.writeHead(200, {
          DAV: '1, 2',
          'MS-Author-Via': 'DAV',
          Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, MOVE, COPY, LOCK, UNLOCK',
          'Content-Length': '0',
        });
        res.end();
        return;
      }

      if (method === 'PROPFIND') {
        await this.handlePropfind(req, res, normalizeSegments(subPath), mountPrefix);
        return;
      }

      if (method === 'GET' || method === 'HEAD') {
        await this.handleGetOrHead(method, req, res, normalizeSegments(subPath));
        return;
      }

      if (method === 'LOCK') {
        const token = `opaquelocktoken:${globalThis.crypto.randomUUID()}`;
        this.locks.set(token, { pathKey, token });
        this.pathLocks.set(pathKey, token);
        const xml = buildLockXml(token);
        res.writeHead(200, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Lock-Token': `<${token}>`,
          'Content-Length': Buffer.byteLength(xml),
        });
        res.end(xml);
        return;
      }

      if (method === 'UNLOCK') {
        const rawHeader = String(req.headers['lock-token'] ?? '');
        const token = rawHeader.replace(/^<|>$/g, '').trim();
        const lock = this.locks.get(token);
        if (lock) {
          this.locks.delete(token);
          this.pathLocks.delete(lock.pathKey);
          const node = await this.resolvePath(normalizeSegments(lock.pathKey));
          if (node?.item && this.pendingWrites.has(node.item.id)) {
            await this.flushItem(node.item.id);
          }
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'PROPPATCH') {
        const segs = normalizeSegments(subPath);
        const xml = `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:"><D:response><D:href>${encodeHref(segs, false, mountPrefix)}</D:href><D:propstat><D:prop/><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>`;
        res.writeHead(207, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Length': Buffer.byteLength(xml),
        });
        res.end(xml);
        return;
      }

      // Mutating methods require online connectivity
      if (!this.opts.isOnline()) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Offline: TeleCloud Virtual Drive is read-only');
        return;
      }

      if (method === 'PUT') {
        await this.handlePut(req, res, normalizeSegments(subPath), pathKey);
        return;
      }

      if (method === 'MKCOL') {
        await this.handleMkcol(res, normalizeSegments(subPath));
        return;
      }

      if (method === 'DELETE') {
        await this.handleDelete(res, normalizeSegments(subPath));
        return;
      }

      if (method === 'MOVE' || method === 'COPY') {
        await this.handleMoveOrCopy(method, req, res, normalizeSegments(subPath), mountPrefix);
        return;
      }

      res.writeHead(405);
      res.end();
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err instanceof Error ? err.message : String(err));
    }
  }

  private async handleJunkRequest(
    method: string,
    req: IncomingMessage,
    res: ServerResponse,
    pathKey: string,
  ): Promise<void> {
    if (method === 'PUT') {
      const body = await readRequestBody(req);
      this.junkFiles.set(pathKey, body);
      res.writeHead(201);
      res.end();
      return;
    }
    if (method === 'GET' || method === 'HEAD') {
      const data = this.junkFiles.get(pathKey);
      if (!data) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Length': data.byteLength });
      res.end(method === 'HEAD' ? undefined : Buffer.from(data));
      return;
    }
    if (method === 'DELETE') {
      this.junkFiles.delete(pathKey);
      res.writeHead(204);
      res.end();
      return;
    }
    if (method === 'LOCK') {
      const token = `opaquelocktoken:${globalThis.crypto.randomUUID()}`;
      res.writeHead(200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Lock-Token': `<${token}>`,
      });
      res.end(buildLockXml(token));
      return;
    }
    if (method === 'UNLOCK') {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  }

  private async handlePropfind(
    req: IncomingMessage,
    res: ServerResponse,
    segments: string[],
    mountPrefix: string,
  ): Promise<void> {
    const node = await this.resolvePath(segments);
    if (!node) {
      res.writeHead(404);
      res.end();
      return;
    }

    const index = this.opts.getIndex();
    const totalUsed = index.items
      .filter((i) => i.trashedAt === null)
      .reduce((s, i) => s + i.size, 0);

    const isCollection = node.kind !== 'item' || node.item!.type === 'folder';
    const selfEntry: DavResourceEntry = {
      href: encodeHref(node.segments, isCollection, mountPrefix),
      displayName: node.displayName,
      isCollection,
      size: node.item ? (this.pendingWrites.get(node.item.id)?.plainSize ?? node.item.size) : 0,
      createdAt: node.item?.createdAt ?? index.updatedAt,
      updatedAt: node.item?.updatedAt ?? index.updatedAt,
      etag: node.item ? `${node.item.id}-${node.item.updatedAt}` : 'telecloud-root',
      mimeType: node.mimeType,
      includeQuota: node.kind === 'root',
      usedBytes: totalUsed,
    };

    const depth = String(req.headers.depth ?? '1');
    const entries: DavResourceEntry[] = [selfEntry];
    if (isCollection && depth !== '0') {
      const children = await this.listChildren(node, mountPrefix);
      entries.push(...children);
    }

    const xml = buildMultiStatusXml(entries);
    res.writeHead(207, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Content-Length': Buffer.byteLength(xml),
    });
    res.end(xml);
  }

  private async handleGetOrHead(
    method: string,
    req: IncomingMessage,
    res: ServerResponse,
    segments: string[],
  ): Promise<void> {
    const node = await this.resolvePath(segments);
    if (!node || node.kind !== 'item' || !node.item || node.item.type === 'folder') {
      res.writeHead(404);
      res.end();
      return;
    }

    const bytes = await this.loadPlainBytes(node.item);
    const total = bytes.byteLength;
    const rangeHeader = req.headers.range;
    const commonHeaders = {
      'Content-Type': node.mimeType || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      ETag: `"${node.item.id}-${node.item.updatedAt}"`,
      'Last-Modified': new Date(node.item.updatedAt).toUTCString(),
    };

    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      let start: number;
      let end: number;
      if (!startStr && endStr) {
        // RFC 7233 suffix-byte-range-spec: bytes=-500 -> last 500 bytes
        const suffixLen = Number(endStr);
        start = Math.max(0, total - suffixLen);
        end = total - 1;
      } else {
        start = startStr ? Number(startStr) : 0;
        end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total || total === 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const slice = bytes.subarray(start, end + 1);
      res.writeHead(206, {
        ...commonHeaders,
        'Content-Length': slice.byteLength,
        'Content-Range': `bytes ${start}-${end}/${total}`,
      });
      res.end(method === 'HEAD' ? undefined : Buffer.from(slice));
      return;
    }

    res.writeHead(200, {
      ...commonHeaders,
      'Content-Length': total,
    });
    res.end(method === 'HEAD' ? undefined : Buffer.from(bytes));
  }

  private async handlePut(
    req: IncomingMessage,
    res: ServerResponse,
    segments: string[],
    pathKey: string,
  ): Promise<void> {
    if (segments.length === 0) {
      res.writeHead(400);
      res.end();
      return;
    }

    const body = await readRequestBody(req);
    const parentSegments = segments.slice(0, -1);
    const fileName = segments[segments.length - 1];
    const parentNode = await this.resolvePath(parentSegments);
    if (!parentNode || (parentNode.kind === 'item' && parentNode.item?.type !== 'folder')) {
      res.writeHead(409);
      res.end();
      return;
    }

    const isVault = parentNode.isVault;
    const { vaultKey } = this.opts.getVaultState();
    if (isVault && !vaultKey) {
      res.writeHead(423); // Locked
      res.end();
      return;
    }

    const parentId = parentNode.kind === 'item' ? parentNode.item!.id : 'root';
    const existingNode = await this.resolvePath(segments);
    if (existingNode && (existingNode.kind !== 'item' || existingNode.item?.type === 'folder')) {
      res.writeHead(405);
      res.end();
      return;
    }
    const now = Date.now();
    const mimeType = guessMimeType(fileName);

    let itemId: string;
    if (existingNode?.kind === 'item' && existingNode.item && existingNode.item.type === 'file') {
      itemId = existingNode.item.id;
      const updated: DriveItem = {
        ...existingNode.item,
        size: body.byteLength,
        updatedAt: now,
      };
      this.opts.setIndex(upsertItem(this.opts.getIndex(), updated, now));
    } else {
      itemId = globalThis.crypto.randomUUID();
      let encryptedMeta: string | null = null;
      if (isVault && vaultKey) {
        encryptedMeta = await encryptVaultMetadata(vaultKey, { name: fileName, mimeType });
        this.vaultMetaCache.set(itemId, { name: fileName, mimeType });
      }
      const created: DriveItem = {
        id: itemId,
        type: 'file',
        name: isVault ? `vault-${itemId.slice(0, 8)}` : fileName,
        parentId,
        size: body.byteLength,
        mimeType: isVault ? 'application/octet-stream' : mimeType,
        createdAt: now,
        updatedAt: now,
        trashedAt: null,
        starred: false,
        isVault,
        encryptedMeta,
        chunks: [],
      };
      this.opts.setIndex(upsertItem(this.opts.getIndex(), created, now));
    }

    // Store disk payload (Vault items are ALWAYS encrypted with TCV1 before touching SSD!)
    const diskBytes = isVault && vaultKey ? await encryptVaultBuffer(vaultKey, body) : body;
    await this.opts.cache.putBuffer(itemId, diskBytes, 'dirty');

    const lockToken = this.pathLocks.get(pathKey) ?? null;
    const prevPending = this.pendingWrites.get(itemId);
    if (prevPending?.timer) clearTimeout(prevPending.timer);
    const nextGen = (prevPending?.generation ?? 0) + 1;

    this.pendingWrites.set(itemId, {
      itemId,
      isVault,
      name: fileName,
      mimeType,
      parentId,
      plainSize: body.byteLength,
      generation: nextGen,
      timer: null,
      lockedByToken: lockToken,
      flushingPromise: prevPending?.flushingPromise ?? null,
    });

    // Explorer 0-byte creation probe: stage locally without spamming Telegram until real write or UNLOCK
    if (body.byteLength > 0 && !lockToken && !prevPending?.flushingPromise) {
      this.scheduleFlush(itemId, false);
    }

    res.writeHead(existingNode ? 204 : 201);
    res.end();
  }

  private async handleMkcol(res: ServerResponse, segments: string[]): Promise<void> {
    if (segments.length === 0) {
      res.writeHead(405);
      res.end();
      return;
    }
    const existing = await this.resolvePath(segments);
    if (existing) {
      res.writeHead(405);
      res.end();
      return;
    }
    const parentNode = await this.resolvePath(segments.slice(0, -1));
    if (!parentNode || (parentNode.kind === 'item' && parentNode.item?.type !== 'folder')) {
      res.writeHead(409);
      res.end();
      return;
    }

    const isVault = parentNode.isVault;
    const { vaultKey } = this.opts.getVaultState();
    if (isVault && !vaultKey) {
      res.writeHead(423);
      res.end();
      return;
    }

    const folderName = segments[segments.length - 1];
    const now = Date.now();
    const id = globalThis.crypto.randomUUID();
    let encryptedMeta: string | null = null;
    if (isVault && vaultKey) {
      encryptedMeta = await encryptVaultMetadata(vaultKey, {
        name: folderName,
        mimeType: 'inode/directory',
      });
      this.vaultMetaCache.set(id, { name: folderName, mimeType: 'inode/directory' });
    }

    const folder: DriveItem = {
      id,
      type: 'folder',
      name: isVault ? `vault-${id.slice(0, 8)}` : folderName,
      parentId: parentNode.kind === 'item' ? parentNode.item!.id : 'root',
      size: 0,
      mimeType: 'inode/directory',
      createdAt: now,
      updatedAt: now,
      trashedAt: null,
      starred: false,
      isVault,
      encryptedMeta,
      chunks: [],
    };
    this.opts.setIndex(upsertItem(this.opts.getIndex(), folder, now));
    await this.opts.onMutated?.();
    res.writeHead(201);
    res.end();
  }

  private async handleDelete(res: ServerResponse, segments: string[]): Promise<void> {
    const node = await this.resolvePath(segments);
    if (!node || node.kind !== 'item' || !node.item) {
      res.writeHead(404);
      res.end();
      return;
    }

    // Safe soft-delete into TeleCloud Trash (preserves Telegram messages!)
    const prevIndex = this.opts.getIndex();
    const nextIndex = trashItem(prevIndex, node.item.id);
    const trashedIds = new Set<string>();
    for (const item of nextIndex.items) {
      const prev = prevIndex.items.find((p) => p.id === item.id);
      if (item.trashedAt !== null && (!prev || prev.trashedAt === null)) {
        trashedIds.add(item.id);
      }
    }

    for (const id of trashedIds) {
      const pending = this.pendingWrites.get(id);
      if (pending?.timer) clearTimeout(pending.timer);
      this.pendingWrites.delete(id);
      await this.opts.cache.remove(id);
    }

    const delPathKey = '/' + segments.join('/');
    const lockTok = this.pathLocks.get(delPathKey);
    if (lockTok) {
      this.pathLocks.delete(delPathKey);
      this.locks.delete(lockTok);
    }

    this.opts.setIndex(nextIndex);
    await this.opts.onMutated?.();
    res.writeHead(204);
    res.end();
  }

  private async handleMoveOrCopy(
    method: 'MOVE' | 'COPY',
    req: IncomingMessage,
    res: ServerResponse,
    srcSegments: string[],
    mountPrefix: string,
  ): Promise<void> {
    const destHeader = String(req.headers.destination ?? '');
    if (!destHeader) {
      res.writeHead(400);
      res.end();
      return;
    }
    const destUrl = new URL(destHeader, 'http://127.0.0.1');
    let destSubPath = destUrl.pathname;
    if (destSubPath.startsWith(mountPrefix)) {
      destSubPath = destSubPath.slice(mountPrefix.length) || '/';
    } else if (destSubPath.startsWith('/dav')) {
      destSubPath = destSubPath.slice(4) || '/';
    } else if (destSubPath.startsWith('/TeleCloud')) {
      destSubPath = destSubPath.slice('/TeleCloud'.length) || '/';
    }
    const destSegments = normalizeSegments(destSubPath);
    if (destSegments.length === 0) {
      res.writeHead(400);
      res.end();
      return;
    }

    const srcNode = await this.resolvePath(srcSegments);
    if (!srcNode || srcNode.kind !== 'item' || !srcNode.item) {
      res.writeHead(404);
      res.end();
      return;
    }

    const destParent = await this.resolvePath(destSegments.slice(0, -1));
    if (!destParent || (destParent.kind === 'item' && destParent.item?.type !== 'folder')) {
      res.writeHead(409);
      res.end();
      return;
    }

    if (destParent.isVault !== srcNode.isVault) {
      res.writeHead(403);
      res.end();
      return;
    }

    const newName = destSegments[destSegments.length - 1];
    const newParentId = destParent.kind === 'item' ? destParent.item!.id : 'root';
    const existingDest = await this.resolvePath(destSegments);
    const overwrite = String(req.headers.overwrite ?? 'T').toUpperCase() !== 'F';

    if (method === 'MOVE' && existingDest?.kind === 'item' && existingDest.item?.id === srcNode.item.id) {
      // Same-path MOVE: do not self-trash
      res.writeHead(204);
      res.end();
      return;
    }

    if (existingDest?.kind === 'item' && existingDest.item) {
      if (!overwrite) {
        res.writeHead(412);
        res.end();
        return;
      }
      this.opts.setIndex(trashItem(this.opts.getIndex(), existingDest.item.id));
    }

    const now = Date.now();
    if (method === 'MOVE') {
      let next = moveItem(this.opts.getIndex(), srcNode.item.id, newParentId, now);
      const moved = next.items.find((i) => i.id === srcNode.item!.id)!;
      const { vaultKey } = this.opts.getVaultState();

      if (moved.isVault && vaultKey) {
        const meta: VaultItemMetadata = { name: newName, mimeType: srcNode.mimeType };
        const encryptedMeta = await encryptVaultMetadata(vaultKey, meta);
        this.vaultMetaCache.set(moved.id, meta);
        next = upsertItem(next, { ...moved, encryptedMeta, updatedAt: now }, now);
      } else {
        next = upsertItem(next, { ...moved, name: newName, updatedAt: now }, now);
      }
      const pending = this.pendingWrites.get(moved.id);
      if (pending) {
        pending.name = newName;
        pending.parentId = newParentId;
      }
      this.opts.setIndex(next);
      await this.opts.onMutated?.();
      res.writeHead(existingDest ? 204 : 201);
      res.end();
      return;
    }

    if (srcNode.item.type === 'folder') {
      res.writeHead(501);
      res.end();
      return;
    }

    // COPY (for files: duplicates metadata & chunks reference)
    const copyId = globalThis.crypto.randomUUID();
    const { vaultKey } = this.opts.getVaultState();
    let encryptedMeta = srcNode.item.encryptedMeta;
    if (srcNode.item.isVault && vaultKey) {
      const meta: VaultItemMetadata = { name: newName, mimeType: srcNode.mimeType };
      encryptedMeta = await encryptVaultMetadata(vaultKey, meta);
      this.vaultMetaCache.set(copyId, meta);
    }
    const copyItem: DriveItem = {
      ...srcNode.item,
      id: copyId,
      name: srcNode.item.isVault ? `vault-${copyId.slice(0, 8)}` : newName,
      parentId: newParentId,
      createdAt: now,
      updatedAt: now,
      encryptedMeta,
    };
    this.opts.setIndex(upsertItem(this.opts.getIndex(), copyItem, now));
    await this.opts.onMutated?.();
    res.writeHead(existingDest ? 204 : 201);
    res.end();
  }
}
