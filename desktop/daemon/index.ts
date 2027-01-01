import * as fs from 'node:fs';
import * as path from 'node:path';
import type { GramJsCredentials } from '../../src/lib/telegram/gramJsTransport';
import { MockTelegramTransport } from '../../src/lib/telegram/mockTransport';
import { DEFAULT_DAEMON_PORT, TeleCloudDaemon } from './server';

function loadEnvFile(filePath: string): Record<string, string> {
  const vars: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return vars;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    vars[key] = val;
  }
  return vars;
}

declare const __TELECLOUD_EMBEDDED_API_ID__: number | undefined;
declare const __TELECLOUD_EMBEDDED_API_HASH__: string | undefined;

function resolveApiCredentials(): GramJsCredentials | null {
  const root = process.cwd();
  const envMerged = {
    ...loadEnvFile(path.join(root, '.env')),
    ...loadEnvFile(path.join(root, '.env.local')),
    ...process.env,
  };
  const embeddedId =
    typeof __TELECLOUD_EMBEDDED_API_ID__ !== 'undefined' ? Number(__TELECLOUD_EMBEDDED_API_ID__) : 0;
  const embeddedHash =
    typeof __TELECLOUD_EMBEDDED_API_HASH__ !== 'undefined'
      ? String(__TELECLOUD_EMBEDDED_API_HASH__).trim()
      : '';
  const apiId = Number(envMerged.VITE_TELEGRAM_API_ID ?? envMerged.TELEGRAM_API_ID ?? embeddedId);
  const apiHash = String(
    envMerged.VITE_TELEGRAM_API_HASH ?? envMerged.TELEGRAM_API_HASH ?? embeddedHash,
  ).trim();
  if (apiId > 0 && apiHash.length > 0) {
    return { apiId, apiHash };
  }
  return null;
}

async function main() {
  const port = Number(process.env.TELECLOUD_DAEMON_PORT ?? DEFAULT_DAEMON_PORT);
  const apiCredentials = resolveApiCredentials();
  const fallbackDemo = process.env.TELECLOUD_DEMO !== '0';

  const daemon = new TeleCloudDaemon({
    port,
    apiCredentials,
    transport: fallbackDemo ? new MockTelegramTransport({ seedDemoFiles: true }) : undefined,
  });

  let info;
  try {
    info = await daemon.start();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'EADDRINUSE') {
      console.log(`[TeleCloud Daemon] Port ${port} already active — reusing running instance.`);
      process.exit(0);
    }
    throw err;
  }
  console.log(`[TeleCloud Daemon] Ready at ${info.baseUrl}`);
  console.log(`[TeleCloud Daemon] WebDAV endpoint: ${info.webdavUrl}`);
  console.log(
    `[TeleCloud Daemon] Telegram API credentials: ${apiCredentials ? 'ready' : 'not configured'}`,
  );

  const shutdown = async () => {
    console.log('[TeleCloud Daemon] Shutting down and unmounting virtual drive...');
    await daemon.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
