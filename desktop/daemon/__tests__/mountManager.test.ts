// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { MountManager } from '../mountManager';

describe('MountManager', () => {
  it('detects free drive letters, WebClient status, and FileSizeLimitInBytes on Windows', async () => {
    const exec = vi.fn(async (file: string, args: string[]) => {
      if (file === 'powershell' && args.join(' ').includes('Get-PSDrive')) {
        return { stdout: 'C\nD\nT\n', stderr: '' };
      }
      if (file === 'powershell' && args.join(' ').includes('Get-Service WebClient')) {
        return { stdout: 'Running\n', stderr: '' };
      }
      if (file === 'reg' && args.join(' ').includes('FileSizeLimitInBytes')) {
        return { stdout: '    FileSizeLimitInBytes    REG_DWORD    0x2faf080\r\n', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    });

    const manager = new MountManager('http://127.0.0.1:47821/dav', {
      platform: 'win32',
      execCommand: exec,
    });

    const status = await manager.getStatus();
    expect(status.mounted).toBe(false);
    expect(status.webClientRunning).toBe(true);
    expect(status.fileSizeLimitBytes).toBe(50_000_000);
    expect(status.availableDriveLetters).not.toContain('T');
    expect(status.availableDriveLetters[0]).toBe('Z');
  });

  it('mounts and unmounts Windows drive via net.exe safely and rejects invalid drive letters', async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const exec = vi.fn(async (file: string, args: string[]) => {
      calls.push({ file, args });
      if (file === 'powershell' && args.join(' ').includes('Get-PSDrive')) {
        return { stdout: 'C\n', stderr: '' };
      }
      if (file === 'powershell' && args.join(' ').includes('Get-Service WebClient')) {
        return { stdout: 'Running\n', stderr: '' };
      }
      if (file === 'reg') {
        return { stdout: '    FileSizeLimitInBytes    REG_DWORD    0xffffffff\r\n', stderr: '' };
      }
      return { stdout: 'The command completed successfully.\n', stderr: '' };
    });

    const manager = new MountManager('http://127.0.0.1:47821/dav', {
      platform: 'win32',
      execCommand: exec,
    });

    await expect(manager.mount('T:; rm -rf')).rejects.toThrow(/drive letter/i);

    const mounted = await manager.mount('T');
    expect(mounted.mounted).toBe(true);
    expect(mounted.driveLetter).toBe('T');
    expect(
      calls.some(
        (c) =>
          c.file === 'net' &&
          c.args[0] === 'use' &&
          c.args[1] === 'T:' &&
          c.args[2] === 'http://localhost:47821/TeleCloud',
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.file === 'reg' &&
          c.args.includes('_LabelFromReg') &&
          c.args.includes('TeleCloud'),
      ),
    ).toBe(true);

    const unmounted = await manager.unmount();
    expect(unmounted.mounted).toBe(false);
    expect(unmounted.driveLetter).toBeNull();
    expect(
      calls.some(
        (c) => c.file === 'net' && c.args[0] === 'use' && c.args[1] === 'T:' && c.args[2] === '/delete',
      ),
    ).toBe(true);
  });

  it('provides clean raise-limit command and non-Windows mount info', async () => {
    const manager = new MountManager('http://127.0.0.1:47821/dav', {
      platform: 'darwin',
      execCommand: vi.fn(async () => ({ stdout: '', stderr: '' })),
    });
    const status = await manager.getStatus();
    expect(status.platform).toBe('darwin');
    expect(status.webdavUrl).toBe('http://127.0.0.1:47821/dav');
    expect(manager.getRaiseLimitCommand()).toContain('FileSizeLimitInBytes');
    expect(manager.getRaiseLimitCommand()).toContain('0xffffffff');
  });
});
