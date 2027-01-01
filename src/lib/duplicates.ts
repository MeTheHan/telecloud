import type { DriveItem } from '../types/drive';
import type { VaultItemMetadata } from './crypto';

export interface DuplicateGroup {
  key: string;
  displayName: string;
  size: number;
  isVault: boolean;
  /** Ordered newest updatedAt first — index 0 is kept by default */
  items: DriveItem[];
  reclaimableBytes: number;
}

export function findDuplicateGroups(
  items: DriveItem[],
  vaultMetaMap: Map<string, VaultItemMetadata>,
  vaultUnlocked: boolean,
): DuplicateGroup[] {
  const buckets = new Map<string, { displayName: string; size: number; isVault: boolean; items: DriveItem[] }>();

  for (const item of items) {
    if (item.type !== 'file' || item.trashedAt !== null) continue;
    if (item.isVault && !vaultUnlocked) continue;
    if (item.size <= 0) continue;

    const meta = item.isVault ? vaultMetaMap.get(item.id) : undefined;
    const displayName = meta?.name ?? item.name;
    const mime = meta?.mimeType ?? item.mimeType;
    const sha256 = item.isVault ? meta?.sha256 : item.sha256;

    // Never mix Vault and non-Vault scopes
    const scope = item.isVault ? 'vault' : 'normal';
    const key = sha256
      ? `${scope}:sha:${sha256}`
      : `${scope}:meta:${item.size}:${mime.toLowerCase()}:${displayName.trim().toLowerCase()}`;

    const existing = buckets.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      buckets.set(key, {
        displayName,
        size: item.size,
        isVault: item.isVault,
        items: [item],
      });
    }
  }

  const groups: DuplicateGroup[] = [];
  for (const [key, group] of buckets.entries()) {
    if (group.items.length < 2) continue;
    group.items.sort((a, b) => b.updatedAt - a.updatedAt);
    groups.push({
      key,
      displayName: group.displayName,
      size: group.size,
      isVault: group.isVault,
      items: group.items,
      reclaimableBytes: group.size * (group.items.length - 1),
    });
  }

  return groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
}
