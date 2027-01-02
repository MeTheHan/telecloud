import { describe, it, expect, vi } from 'vitest';
import { FloodWaitError, parseTelegramError } from '../errors';
import { GramJsTransport } from '../gramJsTransport';
import { MockTelegramTransport } from '../mockTransport';
import { createEmptyIndex } from '../../indexSync';

describe('Telegram transport layer', () => {
  it('parses FLOOD_WAIT errors into FloodWaitError with seconds', () => {
    const err1 = parseTelegramError(new Error('A wait of 42 seconds is required (caused by FLOOD_WAIT_42)'));
    expect(err1).toBeInstanceOf(FloodWaitError);
    expect((err1 as FloodWaitError).seconds).toBe(42);

    const err2 = parseTelegramError({ seconds: 17, errorMessage: 'FLOOD_WAIT' });
    expect(err2).toBeInstanceOf(FloodWaitError);
    expect((err2 as FloodWaitError).seconds).toBe(17);
  });

  it('round-trips auth, channel, uploads, downloads, pinned index, and deletions in MockTelegramTransport', async () => {
    const transport = new MockTelegramTransport({ seedDemoFiles: false });
    await transport.connect();
    await transport.startPhoneAuth('+905551234567');
    const step = await transport.submitPhoneCode('12345');
    expect(step).toBe('authenticated');

    const ch1 = await transport.ensureStorageChannel();
    const ch2 = await transport.ensureStorageChannel();
    expect(ch1).toBe(ch2);

    const payload = new Uint8Array([10, 20, 30, 40, 50]);
    let progressCalls = 0;
    const uploaded = await transport.uploadFile({
      data: payload,
      filename: 'test.bin',
      caption: '{"tc":1,"id":"1","pid":"root","name":"test.bin","part":0,"total":1}',
      onProgress: () => {
        progressCalls++;
      },
    });
    expect(uploaded.size).toBe(5);
    expect(progressCalls).toBeGreaterThan(0);

    const downloaded = await transport.downloadFile({ messageId: uploaded.messageId });
    expect(downloaded).toEqual(payload);

    const idx = createEmptyIndex('dev-test');
    await transport.savePinnedIndex(idx);
    expect(await transport.loadPinnedIndex()).toEqual(idx);

    const msgs = await transport.listChannelMessages();
    expect(msgs.some((m) => m.messageId === uploaded.messageId)).toBe(true);

    await transport.deleteMessages([uploaded.messageId]);
    const msgsAfter = await transport.listChannelMessages();
    expect(msgsAfter.some((m) => m.messageId === uploaded.messageId)).toBe(false);
  });

  it('passes maxBufferSize > payload length to GramJS uploadFile so >20 MB Vault uploads never fail with buffer/filePath error', async () => {
    const transport = new GramJsTransport({ apiId: 12345, apiHash: 'test-hash' });
    const fakeInputFile = { className: 'InputFileBig', id: 99n, parts: 50, name: 'vault.part0.tcv1' };
    const uploadFileMock = vi.fn().mockResolvedValue(fakeInputFile);
    const sendFileMock = vi.fn().mockResolvedValue({ id: 777 });

    // Inject stubbed GramJS client + channel entity
    (transport as unknown as Record<string, unknown>).client = {
      uploadFile: uploadFileMock,
      sendFile: sendFileMock,
    };
    (transport as unknown as Record<string, unknown>).channelEntity = { id: 1 };

    const bigVaultBytes = new Uint8Array(21 * 1024 * 1024); // 21 MB > GramJS 20 MB default cap
    const res = await transport.uploadFile({
      data: bigVaultBytes,
      filename: 'vault.part0.tcv1',
      caption: '{"tc":1,"id":"v1","vault":1,"part":0,"total":1}',
    });

    expect(res).toEqual({ messageId: 777, size: bigVaultBytes.byteLength });
    expect(uploadFileMock).toHaveBeenCalledTimes(1);
    const uploadCallArg = uploadFileMock.mock.calls[0][0];
    expect(uploadCallArg.maxBufferSize).toBeGreaterThan(bigVaultBytes.byteLength);
    expect(uploadCallArg.file.size).toBe(bigVaultBytes.byteLength);
    expect(uploadCallArg.file.buffer).toBeDefined();

    expect(sendFileMock).toHaveBeenCalledTimes(1);
    expect(sendFileMock.mock.calls[0][1].file).toBe(fakeInputFile);
    expect(sendFileMock.mock.calls[0][1].forceDocument).toBe(true);
  });
});
