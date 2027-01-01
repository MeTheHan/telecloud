export class FloodWaitError extends Error {
  readonly seconds: number;

  constructor(seconds: number, message?: string) {
    super(message ?? `Telegram rate limit: wait ${seconds}s`);
    this.name = 'FloodWaitError';
    this.seconds = Math.max(1, Math.ceil(seconds));
  }
}

export function parseTelegramError(err: unknown): Error {
  if (err instanceof FloodWaitError) return err;

  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (
      typeof obj.seconds === 'number' &&
      (String(obj.errorMessage ?? obj.message ?? '').includes('FLOOD') ||
        String(obj.className ?? '').includes('FloodWait'))
    ) {
      return new FloodWaitError(obj.seconds);
    }
    const msg = String(obj.message ?? obj.errorMessage ?? '');
    const match = msg.match(/FLOOD_WAIT_(\d+)/i) ?? msg.match(/wait of (\d+) seconds/i);
    if (match) {
      return new FloodWaitError(Number(match[1]), msg);
    }
  }

  if (err instanceof Error) return err;
  return new Error(String(err));
}
