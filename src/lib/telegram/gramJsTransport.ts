import { Buffer } from 'buffer';
import type {
  ChannelMessageMeta,
  TeleCloudIndex,
  TelegramTransport,
  TelegramUser,
} from '../../types/drive';
import { parseTelegramError } from './errors';

const CHANNEL_TITLE = 'TeleCloud Drive';
const CHANNEL_MARKER = 'telecloud:v1';
const INDEX_FILENAME = 'telecloud-index.json';

export interface GramJsCredentials {
  apiId: number;
  apiHash: string;
}

export class GramJsTransport implements TelegramTransport {
  readonly mode = 'telegram' as const;

  private readonly creds: GramJsCredentials;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private channelEntity: any = null;
  private phoneNumber = '';
  private phoneCodeHash = '';
  private lastIndexMessageId: number | null = null;

  constructor(creds: GramJsCredentials) {
    this.creds = creds;
  }

  private async ensureClient(sessionString: string = ''): Promise<void> {
    if (this.client) return;
    const [{ TelegramClient }, { StringSession }] = await Promise.all([
      import('telegram'),
      import('telegram/sessions'),
    ]);
    const session = new StringSession(sessionString);
    this.client = new TelegramClient(session, this.creds.apiId, this.creds.apiHash, {
      connectionRetries: 3,
      useWSS: typeof window !== 'undefined',
    });
  }

  async connect(session?: string): Promise<boolean> {
    try {
      await this.ensureClient(session ?? '');
      await this.client.connect();
      return Boolean(await this.client.isUserAuthorized());
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async startPhoneAuth(phoneNumber: string): Promise<void> {
    try {
      await this.ensureClient('');
      if (!this.client.connected) {
        await this.client.connect();
      }
      this.phoneNumber = phoneNumber;
      const { Api } = await import('telegram');
      const result = await this.client.invoke(
        new Api.auth.SendCode({
          phoneNumber,
          apiId: this.creds.apiId,
          apiHash: this.creds.apiHash,
          settings: new Api.CodeSettings({}),
        }),
      );
      this.phoneCodeHash = result.phoneCodeHash;
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async submitPhoneCode(code: string): Promise<'authenticated' | 'password_required'> {
    try {
      const { Api } = await import('telegram');
      await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: this.phoneNumber,
          phoneCodeHash: this.phoneCodeHash,
          phoneCode: code.trim(),
        }),
      );
      return 'authenticated';
    } catch (err: unknown) {
      const msg = String((err as { errorMessage?: string; message?: string })?.errorMessage ?? (err as Error)?.message ?? '');
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        return 'password_required';
      }
      throw parseTelegramError(err);
    }
  }

  async submitPassword(password: string): Promise<void> {
    try {
      await this.client.signInWithPassword(
        { apiId: this.creds.apiId, apiHash: this.creds.apiHash },
        {
          password: async () => password,
          onError: (e: Error) => {
            throw e;
          },
        },
      );
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async startQrAuth(
    onQrUrl: (url: string) => void,
    requestPassword?: () => Promise<string>,
  ): Promise<void> {
    try {
      await this.ensureClient('');
      if (!this.client.connected) {
        await this.client.connect();
      }
      await this.client.signInUserWithQrCode(
        { apiId: this.creds.apiId, apiHash: this.creds.apiHash },
        {
          qrCode: async (qr: { token: Uint8Array }) => {
            const b64 = btoa(String.fromCharCode(...qr.token))
              .replace(/\+/g, '-')
              .replace(/\//g, '_')
              .replace(/=+$/, '');
            onQrUrl(`tg://login?token=${b64}`);
          },
          password: requestPassword
            ? async () => requestPassword()
            : undefined,
          onError: (e: Error) => {
            throw e;
          },
        },
      );
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  getSessionString(): string {
    if (!this.client) return '';
    return String(this.client.session.save() ?? '');
  }

  async getCurrentUser(): Promise<TelegramUser> {
    try {
      const me = await this.client.getMe();
      return {
        id: String(me.id),
        firstName: me.firstName ?? 'Telegram',
        lastName: me.lastName ?? undefined,
        username: me.username ?? undefined,
        phone: me.phone ?? undefined,
      };
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async ensureStorageChannel(): Promise<string> {
    if (this.channelEntity) {
      return String(this.channelEntity.id);
    }
    try {
      const { Api } = await import('telegram');
      for await (const dialog of this.client.iterDialogs({})) {
        if (dialog.isChannel && dialog.title === CHANNEL_TITLE) {
          const full = await this.client.invoke(
            new Api.channels.GetFullChannel({ channel: dialog.inputEntity }),
          );
          if (String(full.fullChat?.about ?? '').includes(CHANNEL_MARKER)) {
            this.channelEntity = dialog.entity;
            return String(this.channelEntity.id);
          }
        }
      }

      const created = await this.client.invoke(
        new Api.channels.CreateChannel({
          title: CHANNEL_TITLE,
          about: `${CHANNEL_MARKER} — TeleCloud gizli özel depolama kanalı (yalnızca sen görebilirsin)`,
          broadcast: true,
          megagroup: false,
        }),
      );
      const chat = created.chats?.[0];
      if (!chat) throw new Error('Failed to create TeleCloud Drive channel');
      this.channelEntity = chat;
      return String(chat.id);
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async loadPinnedIndex(): Promise<TeleCloudIndex | null> {
    try {
      await this.ensureStorageChannel();
      const { Api } = await import('telegram');
      const msgs = await this.client.getMessages(this.channelEntity, {
        filter: new Api.InputMessagesFilterPinned(),
        limit: 5,
      });
      for (const msg of msgs) {
        if (msg?.media && String(msg.message ?? '').trim() === 'telecloud:index:v1') {
          try {
            const raw = await this.client.downloadMedia(msg, {});
            if (raw) {
              const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
              const parsed = JSON.parse(new TextDecoder().decode(bytes)) as TeleCloudIndex;
              if (parsed.version === 1) {
                this.lastIndexMessageId = msg.id;
                return parsed;
              }
            }
          } catch {
            // Skip corrupted or unrelated pinned messages
          }
        }
      }
      return null;
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  private async uploadBufferAsInputFile(
    data: Uint8Array,
    filename: string,
    onProgress?: (transferred: number, total: number) => void,
    signal?: AbortSignal,
  ) {
    const { CustomFile } = await import('telegram/client/uploads');
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const customFile = new CustomFile(filename, buffer.length, '', buffer);
    const progressFn = Object.assign(
      (progress: number) => {
        if (signal?.aborted) {
          progressFn.isCanceled = true;
          return;
        }
        onProgress?.(Math.round(progress * buffer.length), buffer.length);
      },
      { isCanceled: Boolean(signal?.aborted) },
    );
    const onAbort = () => {
      progressFn.isCanceled = true;
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      // Pass maxBufferSize > buffer.length so GramJS never drops in-memory CustomFile.buffer
      // for >20 MB files (otherwise GramJS falls back to filePath="" and throws
      // "Either one of `buffer` or `filePath` should be specified").
      return await this.client.uploadFile({
        file: customFile,
        workers: 1,
        maxBufferSize: buffer.length + 1,
        onProgress: progressFn,
      });
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async savePinnedIndex(index: TeleCloudIndex): Promise<void> {
    try {
      await this.ensureStorageChannel();
      const { Api } = await import('telegram');
      const jsonBytes = new TextEncoder().encode(JSON.stringify(index));
      const inputFile = await this.uploadBufferAsInputFile(jsonBytes, INDEX_FILENAME);
      const sent = await this.client.sendFile(this.channelEntity, {
        file: inputFile,
        caption: 'telecloud:index:v1',
        forceDocument: true,
        attributes: [new Api.DocumentAttributeFilename({ fileName: INDEX_FILENAME })],
      });
      await this.client.pinMessage(this.channelEntity, sent.id, { notify: false });
      const prevId = this.lastIndexMessageId;
      this.lastIndexMessageId = sent.id;
      if (prevId && prevId !== sent.id) {
        await this.client.deleteMessages(this.channelEntity, [prevId], { revoke: true });
      }
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async uploadFile(opts: {
    data: Uint8Array;
    filename: string;
    caption: string;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<{ messageId: number; size: number }> {
    try {
      if (opts.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await this.ensureStorageChannel();
      const { Api } = await import('telegram');
      const inputFile = await this.uploadBufferAsInputFile(
        opts.data,
        opts.filename,
        opts.onProgress,
        opts.signal,
      );
      const sent = await this.client.sendFile(this.channelEntity, {
        file: inputFile,
        caption: opts.caption,
        forceDocument: true,
        attributes: [new Api.DocumentAttributeFilename({ fileName: opts.filename })],
      });
      return { messageId: sent.id, size: opts.data.byteLength };
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async downloadFile(opts: {
    messageId: number;
    onProgress?: (transferred: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<Uint8Array> {
    try {
      if (opts.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await this.ensureStorageChannel();
      const msgs = await this.client.getMessages(this.channelEntity, { ids: [opts.messageId] });
      const msg = msgs?.[0];
      if (!msg) throw new Error(`Message ${opts.messageId} not found`);
      const raw = await this.client.downloadMedia(msg, {
        progressCallback: (downloaded: bigint | number, total: bigint | number) => {
          opts.onProgress?.(Number(downloaded), Number(total));
        },
      });
      if (!raw) throw new Error('Empty download payload');
      return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async listChannelMessages(): Promise<ChannelMessageMeta[]> {
    try {
      await this.ensureStorageChannel();
      const results: ChannelMessageMeta[] = [];
      for await (const msg of this.client.iterMessages(this.channelEntity, { limit: 5000 })) {
        if (!msg.message) continue;
        const size = Number(msg.document?.size ?? 0);
        results.push({
          messageId: msg.id,
          size,
          caption: msg.message,
          date: (msg.date ?? Math.floor(Date.now() / 1000)) * 1000,
        });
      }
      return results;
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async deleteMessages(messageIds: number[]): Promise<void> {
    if (messageIds.length === 0) return;
    try {
      await this.ensureStorageChannel();
      await this.client.deleteMessages(this.channelEntity, messageIds, { revoke: true });
    } catch (err) {
      throw parseTelegramError(err);
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.disconnect();
      this.client = null;
      this.channelEntity = null;
    }
  }
}
