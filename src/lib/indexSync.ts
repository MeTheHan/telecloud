import type {
  CaptionMeta,
  ChannelMessageMeta,
  DriveItem,
  TeleCloudIndex,
  Tombstone,
} from '../types/drive';

export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function createEmptyIndex(deviceId: string, now: number = Date.now()): TeleCloudIndex {
  return {
    version: 1,
    updatedAt: now,
    deviceId,
    vaultConfig: null,
    items: [],
    tombstones: [],
  };
}

export function upsertItem(
  index: TeleCloudIndex,
  item: DriveItem,
  now: number = Date.now(),
): TeleCloudIndex {
  const exists = index.items.some((i) => i.id === item.id);
  const items = exists
    ? index.items.map((i) => (i.id === item.id ? item : i))
    : [...index.items, item];
  return {
    ...index,
    updatedAt: now,
    items,
  };
}

export function isDescendantFolder(
  index: TeleCloudIndex,
  candidateParentId: string,
  folderId: string,
): boolean {
  let cursor: string | undefined = candidateParentId;
  const visited = new Set<string>();
  while (cursor && cursor !== 'root') {
    if (cursor === folderId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parent = index.items.find((i) => i.id === cursor);
    cursor = parent?.parentId;
  }
  return false;
}

export function moveItem(
  index: TeleCloudIndex,
  itemId: string,
  newParentId: string,
  now: number = Date.now(),
): TeleCloudIndex {
  const target = index.items.find((i) => i.id === itemId);
  if (!target) return index;
  if (newParentId !== 'root') {
    const dest = index.items.find((i) => i.id === newParentId);
    if (!dest || dest.type !== 'folder' || dest.trashedAt !== null) {
      throw new Error('Destination folder does not exist or is trashed');
    }
    if (dest.isVault !== target.isVault) {
      throw new Error('Cannot move items across Vault boundary');
    }
  }
  if (target.type === 'folder') {
    if (newParentId === itemId || isDescendantFolder(index, newParentId, itemId)) {
      throw new Error('Circular folder move is not allowed');
    }
  }
  return {
    ...index,
    updatedAt: now,
    items: index.items.map((i) =>
      i.id === itemId ? { ...i, parentId: newParentId, updatedAt: now } : i,
    ),
  };
}

export function trashItem(
  index: TeleCloudIndex,
  itemId: string,
  now: number = Date.now(),
): TeleCloudIndex {
  const ids = collectSubtreeIds(index, itemId);
  return {
    ...index,
    updatedAt: now,
    items: index.items.map((i) =>
      ids.has(i.id) ? { ...i, trashedAt: now, updatedAt: now } : i,
    ),
  };
}

export function restoreItem(
  index: TeleCloudIndex,
  itemId: string,
  now: number = Date.now(),
): TeleCloudIndex {
  const ids = collectSubtreeIds(index, itemId);
  return {
    ...index,
    updatedAt: now,
    items: index.items.map((i) =>
      ids.has(i.id) ? { ...i, trashedAt: null, updatedAt: now } : i,
    ),
  };
}

function collectSubtreeIds(index: TeleCloudIndex, rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const item of index.items) {
      if (ids.has(item.parentId) && !ids.has(item.id)) {
        ids.add(item.id);
        added = true;
      }
    }
  }
  return ids;
}

export function permanentlyDeleteItem(
  index: TeleCloudIndex,
  itemId: string,
  now: number = Date.now(),
): { index: TeleCloudIndex; removedMessageIds: number[] } {
  const idsToDelete = collectSubtreeIds(index, itemId);
  const removedMessageIds: number[] = [];
  const remaining: DriveItem[] = [];

  for (const item of index.items) {
    if (idsToDelete.has(item.id)) {
      for (const chunk of item.chunks) {
        removedMessageIds.push(chunk.messageId);
      }
      if (item.thumbnailMessageId) {
        removedMessageIds.push(item.thumbnailMessageId);
      }
    } else {
      remaining.push(item);
    }
  }

  const tombstoneMap = new Map<string, Tombstone>();
  for (const ts of index.tombstones) {
    tombstoneMap.set(ts.id, ts);
  }
  for (const id of idsToDelete) {
    tombstoneMap.set(id, { id, deletedAt: now });
  }

  return {
    index: {
      ...index,
      updatedAt: now,
      items: remaining,
      tombstones: Array.from(tombstoneMap.values()),
    },
    removedMessageIds,
  };
}

export function mergeIndexes(
  local: TeleCloudIndex,
  remote: TeleCloudIndex,
  now: number = Date.now(),
): TeleCloudIndex {
  const tombstoneMap = new Map<string, Tombstone>();
  for (const ts of [...local.tombstones, ...remote.tombstones]) {
    if (now - ts.deletedAt > TOMBSTONE_TTL_MS) continue;
    const existing = tombstoneMap.get(ts.id);
    if (!existing || ts.deletedAt > existing.deletedAt) {
      tombstoneMap.set(ts.id, ts);
    }
  }

  const itemMap = new Map<string, DriveItem>();
  for (const item of [...local.items, ...remote.items]) {
    const ts = tombstoneMap.get(item.id);
    if (ts && ts.deletedAt >= item.updatedAt) {
      continue;
    }
    const existing = itemMap.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) {
      itemMap.set(item.id, item);
    }
  }

  const vaultConfig =
    remote.vaultConfig && (!local.vaultConfig || remote.updatedAt >= local.updatedAt)
      ? remote.vaultConfig
      : local.vaultConfig ?? remote.vaultConfig;

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, now),
    deviceId: local.deviceId,
    vaultConfig,
    items: Array.from(itemMap.values()),
    tombstones: Array.from(tombstoneMap.values()),
  };
}

export function serializeCaption(meta: CaptionMeta): string {
  return JSON.stringify(meta);
}

export function parseCaption(caption: string): CaptionMeta | null {
  if (!caption || !caption.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(caption) as Record<string, unknown>;
    if (parsed.tc !== 1 || typeof parsed.id !== 'string') return null;
    if (typeof parsed.part !== 'number' || typeof parsed.total !== 'number') return null;
    if (parsed.vault === 1) {
      return {
        tc: 1,
        id: parsed.id,
        vault: 1,
        part: parsed.part,
        total: parsed.total,
      };
    }
    if (typeof parsed.name === 'string' && typeof parsed.pid === 'string') {
      return {
        tc: 1,
        id: parsed.id,
        pid: parsed.pid,
        name: parsed.name,
        part: parsed.part,
        total: parsed.total,
        mime: typeof parsed.mime === 'string' ? parsed.mime : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function rebuildIndexFromCaptions(
  messages: ChannelMessageMeta[],
  deviceId: string,
  now: number = Date.now(),
): TeleCloudIndex {
  const grouped = new Map<
    string,
    {
      meta: CaptionMeta;
      date: number;
      chunks: Array<{ messageId: number; size: number; partIndex: number }>;
    }
  >();

  for (const msg of messages) {
    const meta = parseCaption(msg.caption);
    if (!meta) continue;
    const existing = grouped.get(meta.id);
    if (!existing) {
      grouped.set(meta.id, {
        meta,
        date: msg.date,
        chunks: [{ messageId: msg.messageId, size: msg.size, partIndex: meta.part }],
      });
    } else {
      const dup = existing.chunks.some(
        (c) => c.messageId === msg.messageId || c.partIndex === meta.part,
      );
      if (!dup) {
        existing.chunks.push({ messageId: msg.messageId, size: msg.size, partIndex: meta.part });
      }
      if (msg.date > existing.date) existing.date = msg.date;
    }
  }

  const items: DriveItem[] = [];
  const referencedPids = new Set<string>();
  for (const [, entry] of grouped) {
    entry.chunks.sort((a, b) => a.partIndex - b.partIndex);
    const totalSize = entry.chunks.reduce((sum, c) => sum + c.size, 0);
    const meta = entry.meta;
    if ('vault' in meta) {
      items.push({
        id: meta.id,
        type: 'file',
        name: `vault-${meta.id.slice(0, 8)}.tcv1`,
        parentId: 'root',
        size: totalSize,
        mimeType: 'application/octet-stream',
        createdAt: entry.date,
        updatedAt: entry.date,
        trashedAt: null,
        starred: false,
        isVault: true,
        encryptedMeta: null,
        chunks: entry.chunks,
      });
    } else {
      if (meta.pid && meta.pid !== 'root') {
        referencedPids.add(meta.pid);
      }
      items.push({
        id: meta.id,
        type: 'file',
        name: meta.name,
        parentId: meta.pid,
        size: totalSize,
        mimeType: meta.mime ?? 'application/octet-stream',
        createdAt: entry.date,
        updatedAt: entry.date,
        trashedAt: null,
        starred: false,
        isVault: false,
        encryptedMeta: null,
        chunks: entry.chunks,
      });
    }
  }

  for (const pid of referencedPids) {
    if (!items.some((i) => i.id === pid)) {
      items.push({
        id: pid,
        type: 'folder',
        name: `Kurtarılan Klasör (${pid.slice(0, 6)})`,
        parentId: 'root',
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now,
        updatedAt: now,
        trashedAt: null,
        starred: false,
        isVault: false,
        encryptedMeta: null,
        chunks: [],
      });
    }
  }

  return {
    version: 1,
    updatedAt: now,
    deviceId,
    vaultConfig: null,
    items,
    tombstones: [],
  };
}

export function getBreadcrumbs(
  index: TeleCloudIndex,
  folderId: string,
  resolvedVaultNames?: Map<string, string>,
): Array<{ id: string; name: string }> {
  const trail: Array<{ id: string; name: string }> = [];
  let cursor = folderId;
  const visited = new Set<string>();
  while (cursor && cursor !== 'root') {
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const folder = index.items.find((i) => i.id === cursor && i.type === 'folder');
    if (!folder) break;
    const displayName =
      folder.isVault && resolvedVaultNames?.has(folder.id)
        ? resolvedVaultNames.get(folder.id)!
        : folder.name;
    trail.unshift({ id: folder.id, name: displayName });
    cursor = folder.parentId;
  }
  return trail;
}

export function searchItems(
  index: TeleCloudIndex,
  query: string,
  includeVault: boolean = false,
  resolvedVaultNames?: Map<string, string>,
): DriveItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return index.items.filter((item) => {
    if (item.trashedAt !== null) return false;
    if (item.isVault && !includeVault) return false;
    const displayName =
      item.isVault && resolvedVaultNames?.has(item.id)
        ? resolvedVaultNames.get(item.id)!
        : item.name;
    return displayName.toLowerCase().includes(q);
  });
}
