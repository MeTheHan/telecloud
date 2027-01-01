// @vitest-environment node
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TeleCloudIndex } from '../../../src/types/drive';
import { createEmptyIndex } from '../../../src/lib/indexSync';
import { MockTelegramTransport } from '../../../src/lib/telegram/mockTransport';
import { isIgnoredWatchEntry, WatchSyncManager } from '../watchSync';

describe('WatchSyncManager (Auto-Sync Watch Folders)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn().catch(() => {});
    }
  });

  it('ignores OS junk and temporary download files', () => {
    expect(isIgnoredWatchEntry('.DS_Store')).toBe(true);
    expect(isIgnoredWatchEntry('sub/Thumbs.db')).toBe(true);
    expect(isIgnoredWatchEntry('~$budget.xlsx')).toBe(true);
    expect(isIgnoredWatchEntry('video.mp4.crdownload')).toBe(true);
    expect(isIgnoredWatchEntry('node_modules/pkg/index.js')).toBe(true);
    expect(isIgnoredWatchEntry('docs/notes.md')).toBe(false);
  });

  it('syncs new files recursively, skips unchanged files on restart, and NEVER deletes cloud backups on local delete', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tc-watch-test-'));
    const watchDir = path.join(tmpDir, 'MyDocs');
    const subDir = path.join(watchDir, 'Projects');
    const stateFile = path.join(tmpDir, 'watch-state.json');
    await fs.mkdir(subDir, { recursive: true });
    await fs.writeFile(path.join(watchDir, 'hello.txt'), 'Hello Watch!', 'utf8');
    await fs.writeFile(path.join(watchDir, 'Thumbs.db'), 'junk', 'utf8');
    await fs.writeFile(path.join(subDir, 'plan.md'), '# Plan', 'utf8');

    const transport = new MockTelegramTransport({ seedDemoFiles: false });
    await transport.connect();
    await transport.ensureStorageChannel();

    let index: TeleCloudIndex = createEmptyIndex('test-watch');
    let mutatedCount = 0;

    const mgr1 = new WatchSyncManager({
      stateFile,
      debounceMs: 50,
      getTransport: () => transport,
      getIndex: () => index,
      setIndex: (next) => {
        index = next;
      },
      isOnline: () => true,
      onMutated: async () => {
        mutatedCount++;
      },
    });
    cleanups.push(async () => {
      mgr1.stopAll();
      await fs.rm(tmpDir, { recursive: true, force: true });
    });

    const folderCfg = {
      id: 'wf-1',
      localPath: watchDir,
      remoteFolderName: 'Belgeler',
      enabled: true,
    };

    await mgr1.setFolders([folderCfg]);
    await mgr1.flush();

    expect(mgr1.getStatuses()[0].lastError).toBeNull();
    // Only 2 real files uploaded (Thumbs.db ignored)
    const files = index.items.filter((i) => i.type === 'file');
    expect(files.map((f) => f.name).sort()).toEqual(['hello.txt', 'plan.md']);
    expect(files.every((f) => Boolean(f.sha256))).toBe(true);

    // Folder hierarchy: Yedekler -> Belgeler -> Projects
    const folders = index.items.filter((i) => i.type === 'folder');
    expect(folders.map((f) => f.name).sort()).toEqual(['Belgeler', 'Projects', 'Yedekler']);
    expect(mutatedCount).toBe(2);

    // Delete local file -> backup-only must NEVER delete remote item
    await fs.unlink(path.join(watchDir, 'hello.txt'));
    await new Promise((r) => setTimeout(r, 120));
    await mgr1.flush();
    expect(index.items.filter((i) => i.type === 'file' && i.trashedAt === null)).toHaveLength(2);
    mgr1.stopAll();

    // Simulate daemon restart with persistent watch-state.json -> unchanged plan.md must NOT re-upload
    const mgr2 = new WatchSyncManager({
      stateFile,
      debounceMs: 50,
      getTransport: () => transport,
      getIndex: () => index,
      setIndex: (next) => {
        index = next;
      },
      isOnline: () => true,
      onMutated: async () => {
        mutatedCount++;
      },
    });
    cleanups.push(async () => {
      mgr2.stopAll();
    });

    await mgr2.setFolders([folderCfg]);
    await mgr2.flush();
    expect(mutatedCount).toBe(2); // Zero redundant uploads!
  });
});
