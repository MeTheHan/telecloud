export const TELECLOUD_DRAG_MIME = 'application/x-telecloud-item';

export interface FileWithRelativePath {
  file: File;
  relativePath: string;
}

const OS_JUNK_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

function isOsJunkFile(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (!lower) return true;
  if (OS_JUNK_NAMES.has(lower)) return true;
  if (lower.startsWith('._') || lower.startsWith('~$')) return true;
  return false;
}

export function extractFilesFromFileList(files: FileList | File[]): FileWithRelativePath[] {
  const result: FileWithRelativePath[] = [];
  for (const file of Array.from(files)) {
    if (isOsJunkFile(file.name)) continue;
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath?.trim() || file.name;
    result.push({ file, relativePath: rel.replace(/\\/g, '/') });
  }
  return result;
}

interface WebkitEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readDirectoryAllEntries(entry: WebkitEntryLike): Promise<WebkitEntryLike[]> {
  if (!entry.createReader) return [];
  const reader = entry.createReader();
  const all: WebkitEntryLike[] = [];
  while (true) {
    const batch = await new Promise<WebkitEntryLike[]>((resolve) => {
      reader.readEntries(
        (entries) => resolve(entries),
        () => resolve([]),
      );
    });
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function walkEntry(
  entry: WebkitEntryLike,
  prefix: string,
  out: FileWithRelativePath[],
): Promise<void> {
  if (entry.isFile && entry.file) {
    if (isOsJunkFile(entry.name)) return;
    const file = await new Promise<File | null>((resolve) => {
      entry.file!(
        (f) => resolve(f),
        () => resolve(null),
      );
    });
    if (file) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push({ file, relativePath: rel });
    }
    return;
  }
  if (entry.isDirectory) {
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const children = await readDirectoryAllEntries(entry);
    for (const child of children) {
      await walkEntry(child, nextPrefix, out);
    }
  }
}

export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer,
): Promise<FileWithRelativePath[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: WebkitEntryLike[] = [];
    for (const item of Array.from(items)) {
      const getter = (item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntryLike | null })
        .webkitGetAsEntry;
      if (typeof getter === 'function') {
        const entry = getter.call(item);
        if (entry) entries.push(entry);
      }
    }
    if (entries.length > 0) {
      const out: FileWithRelativePath[] = [];
      for (const entry of entries) {
        await walkEntry(entry, '', out);
      }
      if (out.length > 0) return out;
    }
  }
  return extractFilesFromFileList(dataTransfer.files);
}
