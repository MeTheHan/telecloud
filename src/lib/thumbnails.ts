import { useEffect, useRef, useState } from 'react';
import type { DriveItem } from '../types/drive';
import { loadThumbnail, saveThumbnail } from './cache';

export const MAX_THUMBNAIL_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_RAM_ENTRIES = 120;
const MAX_CONCURRENT_FETCHES = 3;
const TARGET_THUMB_DIM = 360;

interface CacheEntry {
  url: string;
  isVault: boolean;
}

const ramCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, { promise: Promise<string | null>; isVault: boolean }>();

let vaultEpoch = 0;
let sessionEpoch = 0;

let activeFetches = 0;
const pendingQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeFetches < MAX_CONCURRENT_FETCHES) {
    activeFetches++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    pendingQueue.push(() => {
      activeFetches++;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeFetches = Math.max(0, activeFetches - 1);
  const next = pendingQueue.shift();
  if (next) next();
}

export function thumbnailCacheKey(item: Pick<DriveItem, 'id' | 'updatedAt'>): string {
  return `${item.id}:${item.updatedAt}`;
}

export function isThumbnailableImage(mime: string, size: number): boolean {
  if (!mime.startsWith('image/')) return false;
  if (size > MAX_THUMBNAIL_SOURCE_BYTES) return false;
  return true;
}

function putRamCache(key: string, entry: CacheEntry): void {
  if (ramCache.has(key)) {
    const existing = ramCache.get(key)!;
    if (existing.url !== entry.url) {
      URL.revokeObjectURL(existing.url);
    }
    ramCache.delete(key);
  }
  ramCache.set(key, entry);
  while (ramCache.size > MAX_RAM_ENTRIES) {
    const oldestKey = ramCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = ramCache.get(oldestKey);
    if (oldest) URL.revokeObjectURL(oldest.url);
    ramCache.delete(oldestKey);
  }
}

export function clearVaultThumbnails(): void {
  vaultEpoch++;
  for (const [key, entry] of ramCache.entries()) {
    if (entry.isVault) {
      URL.revokeObjectURL(entry.url);
      ramCache.delete(key);
    }
  }
  for (const [key, inflight] of inFlight.entries()) {
    if (inflight.isVault) {
      inFlight.delete(key);
    }
  }
}

export function clearAllThumbnails(): void {
  vaultEpoch++;
  sessionEpoch++;
  for (const entry of ramCache.values()) {
    URL.revokeObjectURL(entry.url);
  }
  ramCache.clear();
  inFlight.clear();
}

async function maybeDownscaleBlob(blob: Blob, mime: string): Promise<Blob> {
  // Keep SVG and animated GIF crisp/intact without rasterizing
  if (mime === 'image/svg+xml' || mime === 'image/gif') return blob;
  if (
    typeof createImageBitmap !== 'function' ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return blob;
  }

  try {
    const bitmap = await createImageBitmap(blob);
    try {
      const maxDim = Math.max(bitmap.width, bitmap.height);
      if (maxDim <= TARGET_THUMB_DIM || maxDim === 0) return blob;
      const scale = TARGET_THUMB_DIM / maxDim;
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const out = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.84),
      );
      return out ?? blob;
    } finally {
      bitmap.close();
    }
  } catch {
    return blob;
  }
}

export async function getOrLoadThumbnail(opts: {
  item: DriveItem;
  mime: string;
  fetchBytes: (id: string) => Promise<Uint8Array>;
}): Promise<string | null> {
  const { item, mime, fetchBytes } = opts;
  if (item.type !== 'file' || !isThumbnailableImage(mime, item.size)) {
    return null;
  }

  const key = thumbnailCacheKey(item);
  const cached = ramCache.get(key);
  if (cached) {
    // Refresh LRU recency
    ramCache.delete(key);
    ramCache.set(key, cached);
    return cached.url;
  }

  const existingInflight = inFlight.get(key);
  if (existingInflight) return existingInflight.promise;

  const capturedVaultEpoch = vaultEpoch;
  const capturedSessionEpoch = sessionEpoch;
  const isStale = () =>
    capturedSessionEpoch !== sessionEpoch || (item.isVault && capturedVaultEpoch !== vaultEpoch);

  let task!: Promise<string | null>;
  task = (async () => {
    try {
      // Non-Vault items may read persisted thumbnail from IndexedDB
      if (!item.isVault) {
        try {
          const fromDb = await loadThumbnail(key);
          if (isStale()) return null;
          if (fromDb) {
            const url = URL.createObjectURL(fromDb);
            putRamCache(key, { url, isVault: false });
            return url;
          }
        } catch {
          // ignore IDB read failures and fall through to fetch
        }
      }

      await acquireSlot();
      let bytes: Uint8Array;
      try {
        if (isStale()) return null;
        bytes = await fetchBytes(item.id);
      } finally {
        releaseSlot();
      }
      if (isStale()) return null;

      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const rawBlob = new Blob([copy.buffer], { type: mime });
      const thumbBlob = await maybeDownscaleBlob(rawBlob, mime);
      if (isStale()) return null;

      // Persist ONLY non-Vault thumbnails in IndexedDB
      if (!item.isVault) {
        try {
          await saveThumbnail(key, thumbBlob);
        } catch {
          // non-fatal cache write failure
        }
      }

      if (isStale()) return null;
      const url = URL.createObjectURL(thumbBlob);
      putRamCache(key, { url, isVault: item.isVault });
      return url;
    } catch {
      return null;
    } finally {
      const cur = inFlight.get(key);
      if (cur && cur.promise === task) {
        inFlight.delete(key);
      }
    }
  })();

  inFlight.set(key, { promise: task, isVault: item.isVault });
  return task;
}

export function useItemThumbnail(
  item: DriveItem,
  mime: string,
  fetchBytes: (id: string) => Promise<Uint8Array>,
  enabled = true,
): { url: string | null; loading: boolean; ref: React.RefObject<HTMLDivElement | null> } {
  const canThumb = enabled && item.type === 'file' && isThumbnailableImage(mime, item.size);
  const key = thumbnailCacheKey(item);
  const initialUrl = canThumb ? (ramCache.get(key)?.url ?? null) : null;

  const [url, setUrl] = useState<string | null>(initialUrl);
  const [loading, setLoading] = useState(false);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined' || Boolean(initialUrl),
  );
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!canThumb) {
      setUrl(null);
      setLoading(false);
      return;
    }
    const existing = ramCache.get(key)?.url ?? null;
    if (existing) {
      setUrl(existing);
      setInView(true);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canThumb, key]);

  useEffect(() => {
    if (!canThumb || !inView) return;
    const existing = ramCache.get(key)?.url ?? null;
    if (existing) {
      setUrl(existing);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void getOrLoadThumbnail({ item, mime, fetchBytes })
      .then((resolved) => {
        if (!cancelled) setUrl(resolved);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canThumb, inView, key, item, mime, fetchBytes]);

  return { url, loading, ref };
}
