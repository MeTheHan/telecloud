import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const resourcesDir = path.join(rootDir, 'src-tauri', 'resources');

function loadEnvFile(filePath) {
  const vars = {};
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

const envMerged = {
  ...loadEnvFile(path.join(rootDir, '.env')),
  ...loadEnvFile(path.join(rootDir, '.env.local')),
  ...process.env,
};

const apiId = Number(envMerged.VITE_TELEGRAM_API_ID ?? envMerged.TELEGRAM_API_ID ?? 0);
const apiHash = String(envMerged.VITE_TELEGRAM_API_HASH ?? envMerged.TELEGRAM_API_HASH ?? '').trim();

fs.mkdirSync(resourcesDir, { recursive: true });

const outBundle = path.join(resourcesDir, 'telecloud-daemon.cjs');

await build({
  entryPoints: [path.join(rootDir, 'desktop', 'daemon', 'index.ts')],
  outfile: outBundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  minify: true,
  sourcemap: false,
  define: {
    __TELECLOUD_EMBEDDED_API_ID__: JSON.stringify(apiId > 0 ? apiId : 0),
    __TELECLOUD_EMBEDDED_API_HASH__: JSON.stringify(apiHash),
  },
  logLevel: 'info',
});

// Copy the host's signed Node.js executable alongside the daemon bundle for zero-dependency execution
const nodeSrc = process.execPath;
const nodeExeName = process.platform === 'win32' ? 'node.exe' : 'node';
const staleNodeName = process.platform === 'win32' ? 'node' : 'node.exe';
const staleNodePath = path.join(resourcesDir, staleNodeName);
if (fs.existsSync(staleNodePath)) {
  fs.rmSync(staleNodePath, { force: true });
}
const nodeDest = path.join(resourcesDir, nodeExeName);

const srcStat = fs.statSync(nodeSrc);
const destExists = fs.existsSync(nodeDest);
const destStat = destExists ? fs.statSync(nodeDest) : null;
if (!destStat || destStat.size !== srcStat.size || destStat.mtimeMs !== srcStat.mtimeMs) {
  fs.copyFileSync(nodeSrc, nodeDest);
  fs.utimesSync(nodeDest, srcStat.atime, srcStat.mtime);
}
if (process.platform !== 'win32') {
  fs.chmodSync(nodeDest, 0o755);
}

const bundleKb = (fs.statSync(outBundle).size / 1024).toFixed(1);
const nodeMb = (fs.statSync(nodeDest).size / (1024 * 1024)).toFixed(1);
console.log(
  `[TeleCloud Sidecar] Bundled ${outBundle} (${bundleKb} KB, embedded API creds: ${apiId > 0 && apiHash ? 'yes' : 'no'}) + ${nodeExeName} (${nodeMb} MB)`,
);
