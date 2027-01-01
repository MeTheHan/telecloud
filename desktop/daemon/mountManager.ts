import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type ExecCommandFn = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

export interface MountStatus {
  mounted: boolean;
  driveLetter: string | null;
  webdavUrl: string;
  platform: string;
  webClientRunning: boolean | null;
  fileSizeLimitBytes: number | null;
  availableDriveLetters: string[];
  raiseLimitCommand: string;
}

export interface MountManagerDeps {
  platform?: string;
  execCommand?: ExecCommandFn;
}

const PREFERRED_LETTERS = ['T', 'Z', 'Y', 'X', 'W', 'V', 'U', 'S', 'R', 'Q', 'P', 'M', 'N'];

export class MountManager {
  private readonly webdavUrl: string;
  private readonly platform: string;
  private readonly execCommand: ExecCommandFn;
  private mounted = false;
  private driveLetter: string | null = null;

  constructor(webdavUrl: string, deps: MountManagerDeps = {}) {
    this.webdavUrl = webdavUrl;
    this.platform = deps.platform ?? process.platform;
    this.execCommand =
      deps.execCommand ??
      (async (file, args) => {
        const res = await execFileAsync(file, args, { windowsHide: true });
        return { stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
      });
  }

  private async getUsedWindowsDrives(): Promise<Set<string>> {
    try {
      const { stdout } = await this.execCommand('powershell', [
        '-NoProfile',
        '-Command',
        '(Get-PSDrive -PSProvider FileSystem).Name',
      ]);
      const used = new Set<string>();
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim().toUpperCase();
        if (/^[A-Z]$/.test(trimmed)) used.add(trimmed);
      }
      return used;
    } catch {
      return new Set(['C']);
    }
  }

  private async checkWebClientRunning(): Promise<boolean | null> {
    if (this.platform !== 'win32') return null;
    try {
      const { stdout } = await this.execCommand('powershell', [
        '-NoProfile',
        '-Command',
        '(Get-Service WebClient -ErrorAction SilentlyContinue).Status',
      ]);
      return stdout.trim().toLowerCase() === 'running';
    } catch {
      return false;
    }
  }

  private async readFileSizeLimit(): Promise<number | null> {
    if (this.platform !== 'win32') return null;
    try {
      const { stdout } = await this.execCommand('reg', [
        'query',
        'HKLM\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters',
        '/v',
        'FileSizeLimitInBytes',
      ]);
      const hexMatch = stdout.match(/0x([0-9a-f]+)/i);
      if (hexMatch) return parseInt(hexMatch[1], 16);
      const decMatch = stdout.match(/REG_DWORD\s+(\d+)/i);
      if (decMatch) return parseInt(decMatch[1], 10);
      return null;
    } catch {
      return null;
    }
  }

  getRaiseLimitCommand(): string {
    return 'Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters" -Name "FileSizeLimitInBytes" -Value 0xffffffff; Restart-Service WebClient';
  }

  async getStatus(): Promise<MountStatus> {
    let availableDriveLetters: string[] = [];
    if (this.platform === 'win32') {
      const used = await this.getUsedWindowsDrives();
      availableDriveLetters = PREFERRED_LETTERS.filter((l) => !used.has(l));
    }

    const [webClientRunning, fileSizeLimitBytes] = await Promise.all([
      this.checkWebClientRunning(),
      this.readFileSizeLimit(),
    ]);

    return {
      mounted: this.mounted,
      driveLetter: this.driveLetter,
      webdavUrl: this.webdavUrl,
      platform: this.platform,
      webClientRunning,
      fileSizeLimitBytes,
      availableDriveLetters,
      raiseLimitCommand: this.getRaiseLimitCommand(),
    };
  }

  private getWindowsNetUseTarget(): string {
    // Windows WebClient treats "localhost" as Local Intranet zone and uses path leaf as base label
    const normalized = this.webdavUrl
      .replace('://127.0.0.1:', '://localhost:')
      .replace(/\/dav\/?$/, '/TeleCloud');
    return normalized;
  }

  private async setWindowsExplorerDriveLabel(targetUrl: string): Promise<void> {
    // Sets clean per-user drive label "TeleCloud" in Windows File Explorer (HKCU, zero Admin needed!)
    try {
      const parsed = new URL(targetUrl);
      const port = parsed.port || '80';
      const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '').replaceAll('/', '#');
      const mountPointKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\MountPoints2\\##${parsed.hostname}@${port}#DavWWWRoot${pathPart ? `#${pathPart}` : ''}`;
      await this.execCommand('reg', [
        'add',
        mountPointKey,
        '/v',
        '_LabelFromReg',
        '/t',
        'REG_SZ',
        '/d',
        'TeleCloud',
        '/f',
      ]);
    } catch {
      // Non-fatal cosmetic registry label
    }
  }

  private async startWebClientViaEtwTrigger(): Promise<void> {
    // Official Windows non-admin ETW trigger GUID for WebClient service: 22b6d684-fa63-4578-87c9-effcbe6643c7
    const ps = `
$code = @"
using System;
using System.Runtime.InteropServices;
public class WcTrigger {
  [StructLayout(LayoutKind.Sequential)]
  public struct EVENT_DESCRIPTOR {
    public ushort Id; public byte Version; public byte Channel; public byte Level;
    public byte Opcode; public ushort Task; public ulong Keyword;
  }
  [DllImport("advapi32.dll")]
  static extern uint EventRegister(ref Guid ProviderId, IntPtr EnableCallback, IntPtr CallbackContext, out long RegHandle);
  [DllImport("advapi32.dll")]
  static extern uint EventWrite(long RegHandle, ref EVENT_DESCRIPTOR EventDescriptor, uint UserDataCount, IntPtr UserData);
  [DllImport("advapi32.dll")]
  static extern uint EventUnregister(long RegHandle);
  public static void Fire() {
    Guid g = new Guid("22b6d684-fa63-4578-87c9-effcbe6643c7");
    long h = 0;
    if (EventRegister(ref g, IntPtr.Zero, IntPtr.Zero, out h) == 0) {
      EVENT_DESCRIPTOR desc = new EVENT_DESCRIPTOR();
      EventWrite(h, ref desc, 0, IntPtr.Zero);
      EventUnregister(h);
    }
  }
}
"@
Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
[WcTrigger]::Fire()
for ($i = 0; $i -lt 15; $i++) {
  if ((Get-Service WebClient -ErrorAction SilentlyContinue).Status -eq 'Running') { break }
  Start-Sleep -Milliseconds 200
}
`;
    await this.execCommand('powershell', ['-NoProfile', '-Command', ps]).catch(() => {});
  }

  async mount(requestedLetter?: string): Promise<MountStatus> {
    if (this.platform !== 'win32') {
      return this.getStatus();
    }

    let letter: string;
    if (requestedLetter !== undefined) {
      const clean = requestedLetter.replace(/:$/, '').trim().toUpperCase();
      if (!/^[A-Z]$/.test(clean)) {
        throw new Error(`Invalid drive letter: ${requestedLetter}`);
      }
      letter = clean;
    } else {
      const status = await this.getStatus();
      letter = status.availableDriveLetters[0] ?? 'T';
    }

    if (this.mounted && this.driveLetter && this.driveLetter !== letter) {
      await this.unmount();
    }

    // Ensure Windows WebClient service is running (non-admin ETW trigger!)
    const wcRunning = await this.checkWebClientRunning();
    if (wcRunning === false) {
      await this.startWebClientViaEtwTrigger();
    }

    const target = this.getWindowsNetUseTarget();
    try {
      await this.execCommand('net', ['use', `${letter}:`, target, '/persistent:no']);
      await this.setWindowsExplorerDriveLabel(target);
    } catch (err) {
      const stillStopped = (await this.checkWebClientRunning()) === false;
      if (stillStopped) {
        throw new Error(
          'Windows WebClient servisi başlatılamadı. Yönetici PowerShell ile "Start-Service WebClient" çalıştırıp tekrar dene.',
        );
      }
      throw new Error(
        `Sürücü (${letter}:) bağlanamadı. TeleCloud Disk servisinin çalıştığından emin ol (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
    this.mounted = true;
    this.driveLetter = letter;
    return this.getStatus();
  }

  async unmount(): Promise<MountStatus> {
    if (this.platform === 'win32' && this.driveLetter) {
      const letter = this.driveLetter;
      await this.execCommand('net', ['use', `${letter}:`, '/delete', '/yes']).catch(() => {});
    }
    this.mounted = false;
    this.driveLetter = null;
    return this.getStatus();
  }
}
