import { beforeEach, describe, expect, it } from 'vitest';
import { buildZipArchive, crc32 } from '../zipBuilder';
import { tokenizeLine } from '../syntaxHighlight';
import { findDuplicateGroups } from '../duplicates';
import {
  createSharePackage,
  generateStrongPassphrase,
  openSharePackage,
} from '../sharePackage';
import { useDriveStore } from '../../store/useDriveStore';
import type { DriveItem } from '../../types/drive';

describe('v1.2.0 Core Libraries & Store Extensions', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
  });

  it('zipBuilder builds valid PKZIP archive with CRC32 and UTF-8 folder paths', () => {
    const content = new TextEncoder().encode('Merhaba TeleCloud!');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);

    const zip = buildZipArchive([
      { path: 'Belgeler/not.txt', data: content },
      { path: 'kapak.txt', data: new TextEncoder().encode('abc') },
    ]);

    // Starts with PK\x03\x04 local file header
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);

    // Contains EOCD signature PK\x05\x06 near end
    const eocdIdx = zip.length - 22;
    expect(zip[eocdIdx]).toBe(0x50);
    expect(zip[eocdIdx + 1]).toBe(0x4b);
    expect(zip[eocdIdx + 2]).toBe(0x05);
    expect(zip[eocdIdx + 3]).toBe(0x06);

    const decoded = new TextDecoder().decode(zip);
    expect(decoded).toContain('Belgeler/not.txt');
    expect(decoded).toContain('Merhaba TeleCloud!');
  });

  it('syntaxHighlight tokenizes keywords, strings, comments, and numbers safely', () => {
    const tokens = tokenizeLine('const x = "hello"; // 42', 'ts');
    expect(tokens.some((tk) => tk.kind === 'keyword' && tk.text === 'const')).toBe(true);
    expect(tokens.some((tk) => tk.kind === 'string' && tk.text === '"hello"')).toBe(true);
    expect(tokens.some((tk) => tk.kind === 'comment' && tk.text.includes('// 42'))).toBe(true);
  });

  it('findDuplicateGroups groups duplicates by sha256 or name+size+mime while isolating Vault', () => {
    const base: DriveItem = {
      id: 'a',
      type: 'file',
      name: 'rapor.pdf',
      parentId: 'root',
      size: 5000,
      mimeType: 'application/pdf',
      createdAt: 1000,
      updatedAt: 2000,
      trashedAt: null,
      starred: false,
      isVault: false,
      encryptedMeta: null,
      chunks: [{ messageId: 1, size: 5000, partIndex: 0 }],
    };
    const dupOlder: DriveItem = { ...base, id: 'b', updatedAt: 1000 };
    const vaultSame: DriveItem = { ...base, id: 'v', isVault: true };

    const groups = findDuplicateGroups([base, dupOlder, vaultSame], new Map(), false);
    expect(groups).toHaveLength(1);
    expect(groups[0].items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(groups[0].reclaimableBytes).toBe(5000);
  });

  it('sharePackage round-trips AES-256-GCM .tcv container and rejects wrong passphrase', async () => {
    const raw = new TextEncoder().encode('Gizli belge içeriği 12345');
    const pass = generateStrongPassphrase();
    expect(pass.length).toBeGreaterThanOrEqual(12);

    const pkg = await createSharePackage(
      { name: 'gizli.txt', mimeType: 'text/plain', data: raw },
      pass,
      1000,
    );
    expect(new TextDecoder().decode(pkg.slice(0, 4))).toBe('TCS1');

    const opened = await openSharePackage(pkg, pass, 1000);
    expect(opened.name).toBe('gizli.txt');
    expect(opened.mimeType).toBe('text/plain');
    expect(Array.from(opened.data)).toEqual(Array.from(raw));

    await expect(openSharePackage(pkg, 'wrong-passphrase', 1000)).rejects.toThrow();
  });

  it('setItemTags stores normal tags on DriveItem and encrypts Vault tags inside encryptedMeta', async () => {
    const normal = useDriveStore
      .getState()
      .index.items.find((i) => i.type === 'file' && !i.isVault)!;

    await useDriveStore.getState().setItemTags(normal.id, ['work', 'important']);
    const updatedNormal = useDriveStore.getState().index.items.find((i) => i.id === normal.id)!;
    expect(updatedNormal.tags).toEqual(['work', 'important']);

    // Vault item: tags MUST NOT appear plaintext on DriveItem.tags; only inside vaultMetaMap & encryptedMeta
    await useDriveStore.getState().setupVault('vaultpass123', 1000);
    useDriveStore.getState().setSection('vault');
    const vaultFolderId = await useDriveStore.getState().createFolder('GizliKlasor');
    await useDriveStore.getState().setItemTags(vaultFolderId, ['finance']);

    const vaultItem = useDriveStore.getState().index.items.find((i) => i.id === vaultFolderId)!;
    expect(vaultItem.tags).toBeUndefined();
    expect(useDriveStore.getState().vaultMetaMap[vaultFolderId]?.tags).toEqual(['finance']);
  });

  it('saveTextFile creates a new markdown note and can update an existing text file', async () => {
    const createdId = await useDriveStore
      .getState()
      .saveTextFile({ name: 'fikirler.md', content: '# Merhaba\nNot 1' });
    expect(createdId).toBeTruthy();

    const created = useDriveStore.getState().index.items.find((i) => i.id === createdId)!;
    expect(created.name).toBe('fikirler.md');
    expect(created.mimeType).toBe('text/markdown');

    const bytes1 = await useDriveStore.getState().fetchItemBytes(createdId);
    expect(new TextDecoder().decode(bytes1)).toBe('# Merhaba\nNot 1');

    // Update existing note
    await useDriveStore
      .getState()
      .saveTextFile({ itemId: createdId, name: 'fikirler.md', content: '# Merhaba\nGüncellendi!' });
    const bytes2 = await useDriveStore.getState().fetchItemBytes(createdId);
    expect(new TextDecoder().decode(bytes2)).toBe('# Merhaba\nGüncellendi!');
  });
});
