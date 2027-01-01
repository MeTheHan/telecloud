import type {
  DriveChunk,
  DriveItem,
  TelegramTransport,
  TransferJob,
} from '../types/drive';
import {
  decryptVaultBuffer,
  encryptVaultBuffer,
  encryptVaultMetadata,
} from './crypto';
import { serializeCaption } from './indexSync';
import { FloodWaitError, parseTelegramError } from './telegram/errors';

export const CHUNK_SIZE_BYTES = 1_900 * 1024 * 1024;
export const MAX_CONCURRENT_TRANSFERS = 3;

export interface UploadJobOptions {
  file: Blob;
  name: string;
  mimeType: string;
  parentId: string;
  isVault: boolean;
  vaultKey?: CryptoKey;
  chunkSizeBytes?: number;
}

export interface DownloadJobOptions {
  item: DriveItem;
  vaultKey?: CryptoKey;
  resolvedName?: string;
}

export interface TransferQueueHooks {
  onUploadComplete?: (item: DriveItem) => void | Promise<void>;
  onDownloadComplete?: (item: DriveItem, bytes: Uint8Array, filename: string) => void | Promise<void>;
  floodWaitScaleMs?: number;
}

interface InternalTask {
  job: TransferJob;
  paused: boolean;
  cancelled: boolean;
  abortController: AbortController;
  run: () => Promise<void>;
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class TransferQueue {
  private readonly transport: TelegramTransport;
  private readonly hooks: TransferQueueHooks;
  private readonly tasks = new Map<string, InternalTask>();
  private readonly pendingIds: string[] = [];
  private readonly listeners = new Set<(jobs: TransferJob[]) => void>();
  private activeCount = 0;
  private idleResolvers: Array<() => void> = [];

  constructor(transport: TelegramTransport, hooks: TransferQueueHooks = {}) {
    this.transport = transport;
    this.hooks = hooks;
  }

  subscribe(listener: (jobs: TransferJob[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getJobs());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getJobs(): TransferJob[] {
    return Array.from(this.tasks.values()).map((t) => ({ ...t.job }));
  }

  private emit(): void {
    const snapshot = this.getJobs();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    this.checkIdle();
  }

  private checkIdle(): void {
    if (this.activeCount === 0 && this.pendingIds.length === 0) {
      const hasUnfinishedActive = Array.from(this.tasks.values()).some(
        (t) => t.job.status === 'queued' || t.job.status === 'running' || t.job.status === 'flood_wait',
      );
      if (!hasUnfinishedActive) {
        const resolvers = this.idleResolvers;
        this.idleResolvers = [];
        for (const r of resolvers) r();
      }
    }
  }

  whenIdle(): Promise<void> {
    const hasWork =
      this.activeCount > 0 ||
      this.pendingIds.length > 0 ||
      Array.from(this.tasks.values()).some(
        (t) => t.job.status === 'queued' || t.job.status === 'running' || t.job.status === 'flood_wait',
      );
    if (!hasWork) return Promise.resolve();
    return new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  private async waitIfPaused(task: InternalTask): Promise<void> {
    while (task.paused && !task.cancelled) {
      await new Promise((r) => setTimeout(r, 50));
    }
    if (task.cancelled) {
      throw new DOMException('Cancelled', 'AbortError');
    }
  }

  private abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Cancelled', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private async withFloodWaitRetry<T>(task: InternalTask, op: () => Promise<T>): Promise<T> {
    const scaleMs = this.hooks.floodWaitScaleMs ?? 1000;
    while (true) {
      await this.waitIfPaused(task);
      try {
        return await op();
      } catch (rawErr) {
        if (task.cancelled) throw rawErr;
        const err = parseTelegramError(rawErr);
        if (err instanceof FloodWaitError) {
          task.job.status = 'flood_wait';
          task.job.retryAfterSeconds = err.seconds;
          this.emit();
          await this.abortableSleep(err.seconds * scaleMs, task.abortController.signal);
          if (task.cancelled) throw new DOMException('Cancelled', 'AbortError');
          task.job.status = 'running';
          task.job.retryAfterSeconds = undefined;
          this.emit();
          continue;
        }
        throw err;
      }
    }
  }

  enqueueUpload(opts: UploadJobOptions): string {
    const jobId = generateId();
    const itemId = generateId();
    const chunkSize = opts.chunkSizeBytes ?? CHUNK_SIZE_BYTES;

    const job: TransferJob = {
      id: jobId,
      direction: 'upload',
      name: opts.name,
      totalBytes: opts.file.size,
      transferredBytes: 0,
      status: 'queued',
      itemId,
      isVault: opts.isVault,
    };

    const task: InternalTask = {
      job,
      paused: false,
      cancelled: false,
      abortController: new AbortController(),
      run: async () => {
        let encryptedPayload: Uint8Array | null = null;
        let encryptedMeta: string | null = null;
        let totalPayloadBytes = opts.file.size;

        if (opts.isVault) {
          if (!opts.vaultKey) {
            throw new Error('Vault must be unlocked before uploading to Vault');
          }
          const rawBytes = await blobToUint8Array(opts.file);
          encryptedPayload = await encryptVaultBuffer(opts.vaultKey, rawBytes);
          encryptedMeta = await encryptVaultMetadata(opts.vaultKey, {
            name: opts.name,
            mimeType: opts.mimeType || 'application/octet-stream',
          });
          totalPayloadBytes = encryptedPayload.byteLength;
          job.totalBytes = totalPayloadBytes;
        }

        const totalParts = Math.max(1, Math.ceil(totalPayloadBytes / chunkSize));
        const chunks: DriveChunk[] = [];
        let uploadedSoFar = 0;

        for (let part = 0; part < totalParts; part++) {
          await this.waitIfPaused(task);
          const start = part * chunkSize;
          const end = Math.min(start + chunkSize, totalPayloadBytes);
          const slice = encryptedPayload
            ? encryptedPayload.subarray(start, end)
            : await blobToUint8Array(opts.file.slice(start, end));

          const caption = opts.isVault
            ? serializeCaption({ tc: 1, id: itemId, vault: 1, part, total: totalParts })
            : serializeCaption({
                tc: 1,
                id: itemId,
                pid: opts.parentId,
                name: opts.name,
                part,
                total: totalParts,
                mime: opts.mimeType || 'application/octet-stream',
              });

          const uploadFilename = opts.isVault
            ? `${itemId}.part${part}.tcv1`
            : totalParts > 1
              ? `${opts.name}.part${part + 1}`
              : opts.name;

          const baseOffset = uploadedSoFar;
          const res = await this.withFloodWaitRetry(task, () =>
            this.transport.uploadFile({
              data: slice,
              filename: uploadFilename,
              caption,
              signal: task.abortController.signal,
              onProgress: (transferred) => {
                job.transferredBytes = Math.min(job.totalBytes, baseOffset + transferred);
                this.emit();
              },
            }),
          );

          chunks.push({ messageId: res.messageId, size: res.size, partIndex: part });
          uploadedSoFar += slice.byteLength;
          job.transferredBytes = uploadedSoFar;
          this.emit();
        }

        const now = Date.now();
        const createdItem: DriveItem = {
          id: itemId,
          type: 'file',
          name: opts.isVault ? `vault-${itemId.slice(0, 8)}` : opts.name,
          parentId: opts.parentId,
          size: opts.file.size,
          mimeType: opts.isVault ? 'application/octet-stream' : opts.mimeType || 'application/octet-stream',
          createdAt: now,
          updatedAt: now,
          trashedAt: null,
          starred: false,
          isVault: opts.isVault,
          encryptedMeta,
          chunks,
        };

        await this.hooks.onUploadComplete?.(createdItem);
      },
    };

    this.tasks.set(jobId, task);
    this.pendingIds.push(jobId);
    this.emit();
    this.pump();
    return jobId;
  }

  enqueueDownload(opts: DownloadJobOptions): string {
    const jobId = generateId();
    const displayName = opts.resolvedName ?? opts.item.name;
    const totalChunkBytes = opts.item.chunks.reduce((s, c) => s + c.size, 0) || opts.item.size;

    const job: TransferJob = {
      id: jobId,
      direction: 'download',
      name: displayName,
      totalBytes: totalChunkBytes,
      transferredBytes: 0,
      status: 'queued',
      itemId: opts.item.id,
      isVault: opts.item.isVault,
    };

    const task: InternalTask = {
      job,
      paused: false,
      cancelled: false,
      abortController: new AbortController(),
      run: async () => {
        const sortedChunks = [...opts.item.chunks].sort((a, b) => a.partIndex - b.partIndex);
        const buffers: Uint8Array[] = [];
        let downloadedSoFar = 0;

        for (const chunk of sortedChunks) {
          await this.waitIfPaused(task);
          const baseOffset = downloadedSoFar;
          const bytes = await this.withFloodWaitRetry(task, () =>
            this.transport.downloadFile({
              messageId: chunk.messageId,
              signal: task.abortController.signal,
              onProgress: (transferred) => {
                job.transferredBytes = Math.min(job.totalBytes, baseOffset + transferred);
                this.emit();
              },
            }),
          );
          buffers.push(bytes);
          downloadedSoFar += bytes.byteLength;
          job.transferredBytes = downloadedSoFar;
          this.emit();
        }

        const totalLen = buffers.reduce((sum, b) => sum + b.byteLength, 0);
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const b of buffers) {
          combined.set(b, offset);
          offset += b.byteLength;
        }

        let finalBytes: Uint8Array = combined;
        if (opts.item.isVault) {
          if (!opts.vaultKey) {
            throw new Error('Vault must be unlocked to decrypt this file');
          }
          finalBytes = await decryptVaultBuffer(opts.vaultKey, combined);
        }

        await this.hooks.onDownloadComplete?.(opts.item, finalBytes, displayName);
      },
    };

    this.tasks.set(jobId, task);
    this.pendingIds.push(jobId);
    this.emit();
    this.pump();
    return jobId;
  }

  pause(jobId: string): void {
    const task = this.tasks.get(jobId);
    if (!task) return;
    if (task.job.status === 'running' || task.job.status === 'queued') {
      task.paused = true;
      task.job.status = 'paused';
      this.emit();
    }
  }

  resume(jobId: string): void {
    const task = this.tasks.get(jobId);
    if (!task || !task.paused) return;
    task.paused = false;
    task.job.status = this.pendingIds.includes(jobId) ? 'queued' : 'running';
    this.emit();
    this.pump();
  }

  cancel(jobId: string): void {
    const task = this.tasks.get(jobId);
    if (!task) return;
    task.cancelled = true;
    task.paused = false;
    task.abortController.abort();
    task.job.status = 'cancelled';
    const idx = this.pendingIds.indexOf(jobId);
    if (idx !== -1) this.pendingIds.splice(idx, 1);
    this.emit();
  }

  cancelAll(): void {
    for (const id of Array.from(this.tasks.keys())) {
      this.cancel(id);
    }
    this.tasks.clear();
    this.pendingIds.length = 0;
    this.emit();
  }

  clearFinished(): void {
    for (const [id, task] of this.tasks) {
      if (
        task.job.status === 'completed' ||
        task.job.status === 'cancelled' ||
        task.job.status === 'failed'
      ) {
        this.tasks.delete(id);
      }
    }
    this.emit();
  }

  private pump(): void {
    while (this.activeCount < MAX_CONCURRENT_TRANSFERS && this.pendingIds.length > 0) {
      const nextId = this.pendingIds.shift()!;
      const task = this.tasks.get(nextId);
      if (!task || task.cancelled) continue;

      this.activeCount++;
      task.job.status = task.paused ? 'paused' : 'running';
      this.emit();

      void task
        .run()
        .then(() => {
          if (!task.cancelled) {
            task.job.status = 'completed';
            task.job.transferredBytes = task.job.totalBytes;
          }
        })
        .catch((err) => {
          if (task.cancelled) {
            task.job.status = 'cancelled';
          } else {
            task.job.status = 'failed';
            task.job.error = err instanceof Error ? err.message : String(err);
          }
        })
        .finally(() => {
          this.activeCount--;
          this.emit();
          this.pump();
        });
    }
  }
}
