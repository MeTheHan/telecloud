export const VIRTUAL_FREE_SPACE_BYTES = 10_995_116_277_760; // 10 TB

export interface DavResourceEntry {
  href: string;
  displayName: string;
  isCollection: boolean;
  size: number;
  createdAt: number;
  updatedAt: number;
  etag: string;
  mimeType: string;
  includeQuota?: boolean;
  usedBytes?: number;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function encodeHref(
  segments: string[],
  isCollection: boolean,
  mountPrefix: string = '/dav',
): string {
  const cleanPrefix = mountPrefix.replace(/\/+$/, '') || '/dav';
  const encoded = segments.map((s) => encodeURIComponent(s)).join('/');
  const base = encoded ? `${cleanPrefix}/${encoded}` : `${cleanPrefix}/`;
  return isCollection && !base.endsWith('/') ? `${base}/` : base;
}

export function buildMultiStatusXml(entries: DavResourceEntry[]): string {
  const responses = entries
    .map((entry) => {
      const resourceType = entry.isCollection ? '<D:collection/>' : '';
      const contentProps = entry.isCollection
        ? ''
        : `<D:getcontentlength>${entry.size}</D:getcontentlength><D:getcontenttype>${escapeXml(entry.mimeType || 'application/octet-stream')}</D:getcontenttype>`;
      const quotaProps = entry.includeQuota
        ? `<D:quota-available-bytes>${VIRTUAL_FREE_SPACE_BYTES}</D:quota-available-bytes><D:quota-used-bytes>${entry.usedBytes ?? 0}</D:quota-used-bytes>`
        : '';

      return `<D:response>
  <D:href>${escapeXml(entry.href)}</D:href>
  <D:propstat>
    <D:prop>
      <D:displayname>${escapeXml(entry.displayName)}</D:displayname>
      <D:resourcetype>${resourceType}</D:resourcetype>
      <D:creationdate>${new Date(entry.createdAt).toISOString()}</D:creationdate>
      <D:getlastmodified>${new Date(entry.updatedAt).toUTCString()}</D:getlastmodified>
      <D:getetag>"${escapeXml(entry.etag)}"</D:getetag>
      ${contentProps}
      ${quotaProps}
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
${responses}
</D:multistatus>`;
}

export function buildLockXml(lockToken: string, owner: string = 'TeleCloud'): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<D:prop xmlns:D="DAV:">
  <D:lockdiscovery>
    <D:activelock>
      <D:locktype><D:write/></D:locktype>
      <D:lockscope><D:exclusive/></D:lockscope>
      <D:depth>0</D:depth>
      <D:owner><D:href>${escapeXml(owner)}</D:href></D:owner>
      <D:timeout>Second-3600</D:timeout>
      <D:locktoken><D:href>${escapeXml(lockToken)}</D:href></D:locktoken>
    </D:activelock>
  </D:lockdiscovery>
</D:prop>`;
}
