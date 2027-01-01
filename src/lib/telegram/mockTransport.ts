import type {
  ChannelMessageMeta,
  TeleCloudIndex,
  TelegramTransport,
  TelegramUser,
} from '../../types/drive';
import { createEmptyIndex, serializeCaption, upsertItem } from '../indexSync';

interface StoredMessage {
  messageId: number;
  data: Uint8Array;
  caption: string;
  date: number;
}

export interface MockTransportOptions {
  seedDemoFiles?: boolean;
  delayMs?: number;
  beforeUpload?: (attempt: number) => Promise<void> | void;
}

export class MockTelegramTransport implements TelegramTransport {
  readonly mode = 'demo' as const;

  private connected = false;
  private channelId: string | null = null;
  private nextMessageId = 1000;
  private messages = new Map<number, StoredMessage>();
  private pinnedIndex: TeleCloudIndex | null = null;
  private uploadAttempts = 0;
  private readonly opts: MockTransportOptions;

  constructor(opts: MockTransportOptions = { seedDemoFiles: true }) {
    this.opts = opts;
    if (opts.seedDemoFiles) {
      this.seedDemoData();
    }
  }

  private seedDemoData(): void {
    const now = Date.now();
    let idx = createEmptyIndex('demo-web', now);

    const docsFolderId = 'demo-folder-docs';
    const mediaFolderId = 'demo-folder-media';

    idx = upsertItem(
      idx,
      {
        id: docsFolderId,
        type: 'folder',
        name: 'Belgelerim',
        parentId: 'root',
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now - 86_400_000,
        updatedAt: now - 86_400_000,
        trashedAt: null,
        starred: true,
        isVault: false,
        encryptedMeta: null,
        chunks: [],
      },
      now,
    );

    idx = upsertItem(
      idx,
      {
        id: mediaFolderId,
        type: 'folder',
        name: 'Fotoğraflar',
        parentId: 'root',
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now - 43_200_000,
        updatedAt: now - 43_200_000,
        trashedAt: null,
        starred: false,
        isVault: false,
        encryptedMeta: null,
        chunks: [],
      },
      now,
    );

    const welcomeText = new TextEncoder().encode(
      'TeleCloud Demo Moduna Hoş Geldin!\n\nBurada klasör oluşturabilir, dosya yükleyebilir, Kasa (Vault) şifrelemesini test edebilir ve tüm arayüzü deneyimleyebilirsin.',
    );
    const welcomeMsgId = this.nextMessageId++;
    this.messages.set(welcomeMsgId, {
      messageId: welcomeMsgId,
      data: welcomeText,
      caption: serializeCaption({
        tc: 1,
        id: 'demo-welcome-txt',
        pid: 'root',
        name: 'Hosgeldiniz.txt',
        part: 0,
        total: 1,
        mime: 'text/plain',
      }),
      date: now - 3_600_000,
    });

    idx = upsertItem(
      idx,
      {
        id: 'demo-welcome-txt',
        type: 'file',
        name: 'Hosgeldiniz.txt',
        parentId: 'root',
        size: welcomeText.byteLength,
        mimeType: 'text/plain',
        createdAt: now - 3_600_000,
        updatedAt: now - 3_600_000,
        trashedAt: null,
        starred: true,
        isVault: false,
        encryptedMeta: null,
        chunks: [{ messageId: welcomeMsgId, size: welcomeText.byteLength, partIndex: 0 }],
      },
      now,
    );

    const svgImage = new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs><rect width="800" height="450" fill="url(#g)"/><text x="400" y="215" font-family="sans-serif" font-size="44" font-weight="bold" fill="white" text-anchor="middle">TeleCloud Demo</text><text x="400" y="265" font-family="sans-serif" font-size="22" fill="#e0f2fe" text-anchor="middle">Sınırsız Bulut Depolama</text></svg>`,
    );
    const imgMsgId = this.nextMessageId++;
    this.messages.set(imgMsgId, {
      messageId: imgMsgId,
      data: svgImage,
      caption: serializeCaption({
        tc: 1,
        id: 'demo-cover-svg',
        pid: mediaFolderId,
        name: 'TeleCloud-Kapak.svg',
        part: 0,
        total: 1,
        mime: 'image/svg+xml',
      }),
      date: now - 1_800_000,
    });

    idx = upsertItem(
      idx,
      {
        id: 'demo-cover-svg',
        type: 'file',
        name: 'TeleCloud-Kapak.svg',
        parentId: mediaFolderId,
        size: svgImage.byteLength,
        mimeType: 'image/svg+xml',
        createdAt: now - 1_800_000,
        updatedAt: now - 1_800_000,
        trashedAt: null,
        starred: false,
        isVault: false,
        encryptedMeta: null,
        chunks: [{ messageId: imgMsgId, size: svgImage.byteLength, partIndex: 0 }],
      },
      now,
    );

    this.pinnedIndex = idx;
    this.channelId = 'demo-channel-1';
  }

  async connect(_session?: string): Promise<boolean> {
    this.connected = true;
    return true;
  }

  async startPhoneAuth(_phoneNumber: string): Promise<void> {
    this.connected = true;
  }

  async submitPhoneCode(_code: string): Promise<'authenticated' | 'password_required'> {
    return 'authenticated';
  }

  async submitPassword(_password: string): Promise<void> {
    // no-op in mock
  }

  async startQrAuth(onQrUrl: (url: string) => void): Promise<void> {
    onQrUrl('tg://login?token=demo');
  }

  getSessionString(): string {
    return this.connected ? 'demo-session' : '';
  }

  async getCurrentUser(): Promise<TelegramUser> {
    return {
      id: 'demo-user',
      firstName: 'Demo',
      lastName: 'Kullanıcı',
      username: 'telecloud_demo',
    };
  }

  async ensureStorageChannel(): Promise<string> {
    if (!this.channelId) {
      this.channelId = 'demo-channel-1';
    }
    return this.channelId;
  }

  async loadPinnedIndex(): Promise<TeleCloudIndex | null> {
    return this.pinnedIndex ? structuredClone(this.pinnedIndex) : null;
  }

  async savePinnedIndex(index: TeleCloudIndex): Promise<void> {
    this.pinnedIndex = structuredClone(index);
  }

  async uploadFile(opts: {
    data: Uint8Array;
    filename: string;
    caption: string;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<{ messageId: number; size: number }> {
    this.uploadAttempts++;
    if (this.opts.beforeUpload) {
      await this.opts.beforeUpload(this.uploadAttempts);
    }
    if (opts.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (this.opts.delayMs) {
      await new Promise((r) => setTimeout(r, this.opts.delayMs));
    }
    const copy = new Uint8Array(opts.data.byteLength);
    copy.set(opts.data);
    const messageId = this.nextMessageId++;
    this.messages.set(messageId, {
      messageId,
      data: copy,
      caption: opts.caption,
      date: Date.now(),
    });
    opts.onProgress?.(copy.byteLength, copy.byteLength);
    return { messageId, size: copy.byteLength };
  }

  async downloadFile(opts: {
    messageId: number;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<Uint8Array> {
    if (opts.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const msg = this.messages.get(opts.messageId);
    if (!msg) {
      throw new Error(`Message ${opts.messageId} not found`);
    }
    opts.onProgress?.(msg.data.byteLength, msg.data.byteLength);
    const copy = new Uint8Array(msg.data.byteLength);
    copy.set(msg.data);
    return copy;
  }

  async listChannelMessages(): Promise<ChannelMessageMeta[]> {
    return Array.from(this.messages.values()).map((m) => ({
      messageId: m.messageId,
      size: m.data.byteLength,
      caption: m.caption,
      date: m.date,
    }));
  }

  async deleteMessages(messageIds: number[]): Promise<void> {
    for (const id of messageIds) {
      this.messages.delete(id);
    }
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }
}
