const EXACT_JUNK_NAMES = new Set([
  'desktop.ini',
  'thumbs.db',
  '.ds_store',
  'icon\r',
  '.spotlight-v100',
  '.trashes',
  '.fseventsd',
  'autorun.inf',
]);

export function isOsJunkPath(urlPath: string): boolean {
  const clean = urlPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) return false;
  const leaf = segments[segments.length - 1];
  const lower = leaf.toLowerCase();

  if (EXACT_JUNK_NAMES.has(lower)) return true;
  if (leaf.startsWith('._')) return true;
  if (leaf.startsWith('~$')) return true;
  if (lower.endsWith('.tmp') && (leaf.startsWith('~') || leaf.startsWith('.'))) return true;
  return false;
}
