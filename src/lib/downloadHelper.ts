export type DownloadStrategy = 'file-picker' | 'sw-stream' | 'blob-warn';

export function detectDownloadStrategy(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  hasFilePicker: boolean = typeof window !== 'undefined' && 'showSaveFilePicker' in window,
): DownloadStrategy {
  if (hasFilePicker) return 'file-picker';
  const isIOS = /iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && /Mobile/i.test(userAgent));
  if (isIOS) return 'blob-warn';
  return 'sw-stream';
}

export async function saveBytesToDevice(
  bytes: Uint8Array,
  filename: string,
  mimeType: string = 'application/octet-stream',
): Promise<void> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  await saveBlobToDevice(blob, filename);
}

export async function saveBlobToDevice(blob: Blob, filename: string): Promise<void> {
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    try {
      const picker = (window as unknown as {
        showSaveFilePicker: (opts: { suggestedName: string }) => Promise<{
          createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
        }>;
      }).showSaveFilePicker;
      const handle = await picker({ suggestedName: filename });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
      // Fall through to anchor download if picker fails
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
