import { describe, it, expect } from 'vitest';
import { FloodWaitError, parseTelegramError } from '../errors';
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
});
