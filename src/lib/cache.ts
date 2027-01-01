import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { TeleCloudIndex } from '../types/drive';

interface StoredBlob {
  bytes: Uint8Array;
  type: string;
}

interface TeleCloudDB extends DBSchema {
  meta: {
    key: string;
    value: unknown;
  };
  thumbnails: {
    key: string;
    value: StoredBlob;
  };
}

const DB_NAME = 'telecloud-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<TeleCloudDB>> | null = null;

function getDb(): Promise<IDBPDatabase<TeleCloudDB>> {
  if (!dbPromise) {
    dbPromise = openDB<TeleCloudDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
        if (!db.objectStoreNames.contains('thumbnails')) {
          db.createObjectStore('thumbnails');
        }
      },
    });
  }
  return dbPromise;
}

export type CacheNamespace = 'telegram' | 'demo';

export async function saveCachedIndex(
  index: TeleCloudIndex,
  namespace: CacheNamespace = 'telegram',
): Promise<void> {
  const db = await getDb();
  await db.put('meta', index, `index:${namespace}`);
}

export async function loadCachedIndex(
  namespace: CacheNamespace = 'telegram',
): Promise<TeleCloudIndex | null> {
  const db = await getDb();
  const value = await db.get('meta', `index:${namespace}`);
  return (value as TeleCloudIndex | undefined) ?? null;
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

export async function saveThumbnail(itemId: string, blob: Blob): Promise<void> {
  const db = await getDb();
  const bytes = await blobToUint8Array(blob);
  await db.put('thumbnails', { bytes, type: blob.type }, itemId);
}

export async function loadThumbnail(itemId: string): Promise<Blob | null> {
  const db = await getDb();
  const stored = await db.get('thumbnails', itemId);
  if (!stored) return null;
  const copy = new Uint8Array(stored.bytes.byteLength);
  copy.set(stored.bytes);
  return new Blob([copy.buffer], { type: stored.type });
}

export async function saveSession(session: string): Promise<void> {
  const db = await getDb();
  await db.put('meta', session, 'session');
}

export async function loadSession(): Promise<string | null> {
  const db = await getDb();
  const value = await db.get('meta', 'session');
  return typeof value === 'string' ? value : null;
}

export async function clearSession(): Promise<void> {
  const db = await getDb();
  await db.delete('meta', 'session');
}

export async function clearAllCache(): Promise<void> {
  const db = await getDb();
  await db.clear('meta');
  await db.clear('thumbnails');
}
