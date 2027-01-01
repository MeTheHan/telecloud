import { beforeEach, describe, expect, it } from 'vitest';
import { extractFilesFromFileList } from '../folderUpload';
import { useDriveStore } from '../../store/useDriveStore';

function makeFileWithRelPath(name: string, relPath: string, content = 'hello'): File {
  const file = new File([content], name, { type: 'text/plain' });
  Object.defineProperty(file, 'webkitRelativePath', {
    configurable: true,
    value: relPath,
  });
  return file;
}

describe('Recursive Folder Upload', () => {
  beforeEach(async () => {
    localStorage.clear();
    await useDriveStore.getState().logout();
    await useDriveStore.getState().loginDemo();
  });

  it('extractFilesFromFileList preserves relative paths and filters OS junk', () => {
    const f1 = makeFileWithRelPath('notes.txt', 'Proje/Belgeler/notes.txt');
    const junk = makeFileWithRelPath('Thumbs.db', 'Proje/Thumbs.db');
    const extracted = extractFilesFromFileList([f1, junk]);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].relativePath).toBe('Proje/Belgeler/notes.txt');
  });

  it('uploadFolderEntries creates nested folders without duplicating siblings and enqueues files into leaf folders', async () => {
    const f1 = makeFileWithRelPath('a.txt', 'Proje/Alt/a.txt', 'aaa');
    const f2 = makeFileWithRelPath('b.txt', 'Proje/Alt/b.txt', 'bbb');
    const f3 = makeFileWithRelPath('readme.txt', 'Proje/readme.txt', 'ccc');

    const res = await useDriveStore
      .getState()
      .uploadFolderEntries(extractFilesFromFileList([f1, f2, f3]));

    expect(res.fileCount).toBe(3);
    expect(res.rootFolderName).toBe('Proje');

    const items = useDriveStore.getState().index.items;
    const projeFolders = items.filter((i) => i.type === 'folder' && i.name === 'Proje');
    expect(projeFolders).toHaveLength(1);

    const altFolders = items.filter(
      (i) => i.type === 'folder' && i.name === 'Alt' && i.parentId === projeFolders[0].id,
    );
    expect(altFolders).toHaveLength(1);
  });
});
