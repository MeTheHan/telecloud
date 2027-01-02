export type Locale = 'tr' | 'en' | 'ja';
export type ThemeMode = 'light' | 'dark';
export type DriveSection = 'files' | 'recent' | 'media' | 'starred' | 'vault' | 'trash' | 'vdrive';
export type SortField = 'name' | 'updatedAt' | 'size' | 'type';
export type SortDirection = 'asc' | 'desc';
export type MediaFilter = 'all' | 'image' | 'video';

export interface DriveChunk {
  messageId: number;
  size: number;
  partIndex: number;
}

export interface VaultConfig {
  enabled: boolean;
  salt: string;
  iterations: number;
  canary: string;
}

export interface DriveItem {
  id: string;
  type: 'file' | 'folder';
  name: string;
  parentId: string;
  size: number;
  mimeType: string;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  starred: boolean;
  isVault: boolean;
  encryptedMeta: string | null;
  chunks: DriveChunk[];
  thumbnailMessageId?: number | null;
  tags?: string[];
  sha256?: string;
}

export interface Tombstone {
  id: string;
  deletedAt: number;
}

export interface TeleCloudIndex {
  version: 1;
  updatedAt: number;
  deviceId: string;
  vaultConfig: VaultConfig | null;
  items: DriveItem[];
  tombstones: Tombstone[];
}

export type CaptionMeta =
  | {
      tc: 1;
      id: string;
      pid: string;
      name: string;
      part: number;
      total: number;
      mime?: string;
    }
  | {
      tc: 1;
      id: string;
      vault: 1;
      part: number;
      total: number;
    };

export type TransferDirection = 'upload' | 'download';

export type TransferStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'flood_wait'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface TransferJob {
  id: string;
  direction: TransferDirection;
  name: string;
  totalBytes: number;
  transferredBytes: number;
  status: TransferStatus;
  retryAfterSeconds?: number;
  error?: string;
  itemId?: string;
  isVault?: boolean;
}

export interface TelegramUser {
  id: string;
  firstName: string;
  lastName?: string;
  username?: string;
  phone?: string;
}

export interface ChannelMessageMeta {
  messageId: number;
  size: number;
  caption: string;
  date: number;
}

export type AuthStep =
  | 'idle'
  | 'phone_code_required'
  | 'password_required'
  | 'qr_waiting'
  | 'authenticated';

export interface AuthState {
  step: AuthStep;
  qrUrl?: string;
  user?: TelegramUser;
  error?: string;
}

export interface TelegramTransport {
  readonly mode: 'telegram' | 'demo';
  connect(session?: string): Promise<boolean>;
  startPhoneAuth(phoneNumber: string): Promise<void>;
  submitPhoneCode(code: string): Promise<'authenticated' | 'password_required'>;
  submitPassword(password: string): Promise<void>;
  startQrAuth(
    onQrUrl: (url: string) => void,
    requestPassword?: () => Promise<string>,
  ): Promise<void>;
  getSessionString(): string;
  getCurrentUser(): Promise<TelegramUser>;
  ensureStorageChannel(): Promise<string>;
  loadPinnedIndex(): Promise<TeleCloudIndex | null>;
  savePinnedIndex(index: TeleCloudIndex): Promise<void>;
  uploadFile(opts: {
    data: Uint8Array;
    filename: string;
    caption: string;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<{ messageId: number; size: number }>;
  downloadFile(opts: {
    messageId: number;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<Uint8Array>;
  listChannelMessages(): Promise<ChannelMessageMeta[]>;
  deleteMessages(messageIds: number[]): Promise<void>;
  disconnect(): Promise<void>;
}
