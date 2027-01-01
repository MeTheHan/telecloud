# TeleCloud Faz 2 (Desktop & Virtual `T:` Drive) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build TeleCloud Phase 2 — a loopback-only Windows/macOS/Linux WebDAV virtual drive (`T:`) daemon with smart LRU SSD caching, zero-plaintext Vault disk policy, 15s pull-merge-push sync, a React Virtual Drive control panel, and a Tauri 2 desktop shell with system tray.

**Architecture:** The local daemon (`desktop/daemon/`) is the sole Telegram MTProto owner on desktop, reusing Phase 1's `src/lib/indexSync.ts`, `src/lib/crypto.ts`, `src/lib/transferQueue.ts`, and `src/lib/telegram/` directly. It exposes a Windows-Explorer-compatible RFC 4918 WebDAV server (`/dav`) and a localhost Control API (`/_telecloud`) strictly on `127.0.0.1`, paired with an animated React Virtual Drive panel and a Tauri 2 desktop window + system tray.

**Tech Stack:** Node.js 24 (`node:http`, `node:fs`), TypeScript, Vitest, React 19, Framer Motion, Tailwind CSS v4, Tauri 2 (Rust 1.100, TrayIcon).

**Spec:** `docs/superpowers/specs/2027-01-01-telecloud-faz2-design.md`

## Global Constraints

- **Loopback only:** Always bind WebDAV & Control HTTP server strictly to `127.0.0.1` (never `0.0.0.0`).
- **Zero data loss:** `LocalDiskCache.evictIfNeeded()` MUST NEVER evict entries with `state === 'dirty'` or `'uploading'`.
- **Zero plaintext Vault on SSD:** All Vault cache files on disk MUST remain `TCV1`-encrypted; decrypt only in memory on read while Vault is unlocked.
- **Safe WebDAV `DELETE`:** `DELETE` on `/dav` MUST soft-delete into TeleCloud Trash (`trashedAt`), never permanently erase Telegram messages.
- **OS junk filter:** `desktop.ini`, `Thumbs.db`, `.DS_Store`, `._*`, `~$*` MUST be handled in temporary memory and NEVER uploaded to Telegram or added to `TeleCloudIndex`.
- **Virtual free space:** WebDAV `PROPFIND` MUST advertise `10995116277760` bytes (`10 TB`) in `quota-available-bytes`.
- **\$0 server cost:** Zero external backend/relay servers.

## Review Focus

1. **LRU eviction protecting dirty/uploading files & temporary oversize** → A dirty file must never be evicted even when cache exceeds `maxBytes`, and a single clean file larger than `maxBytes` must be allowed while active and evicted once clean (pinned in Task 1).
2. **Windows Explorer 0-byte `PUT` → `LOCK` → real `PUT` → `UNLOCK` flow & OS junk files** → Explorer write flow must upload once to Telegram (not spam 0-byte files) and `Thumbs.db`/`desktop.ini`/`~$doc.docx` must never reach Telegram or `TeleCloudIndex` (pinned in Task 2).
3. **WebDAV `DELETE` soft-delete & in-place `PUT` overwrite** → `DELETE` sets `trashedAt` (preserving Telegram chunks); overwriting an existing path updates the same `DriveItem` in place and deletes superseded chunks only after the new upload succeeds (pinned in Task 2).
4. **Vault zero-plaintext SSD policy & offline `503` write guard** → Writing to `/dav/Kasa/...` must persist `TCV1` ciphertext (never plaintext) on SSD; offline write attempts on `/dav` must return HTTP `503` while cached `GET` reads still return `200`/`206` (pinned in Task 2).
5. **Pull-merge-push sync & graceful shutdown unmount** → Remote changes added while daemon runs must merge without clobbering local items, and shutting down daemon must unmount the drive cleanly (pinned in Task 4).

---

### Task 1: Smart LRU SSD Cache (`desktop/daemon/diskCache.ts`)

**Files:**
- Create: `desktop/daemon/diskCache.ts`
- Test: `desktop/daemon/__tests__/diskCache.test.ts`

**Interfaces:**
- Consumes: `node:fs/promises`, `node:fs`, `node:path`
- Produces:
  - `CacheEntryState = 'clean' | 'dirty' | 'uploading'`
  - `CacheStats = { usedBytes: number; maxBytes: number; entryCount: number; dirtyCount: number }`
  - `class LocalDiskCache`:
    - `constructor(cacheDir: string, maxBytes?: number)` (default `1024 * 1024 * 1024` = 1 GB)
    - `init(): Promise<void>`
    - `setMaxBytes(maxBytes: number): Promise<void>`
    - `putBuffer(key: string, data: Uint8Array, state: CacheEntryState): Promise<string>`
    - `markState(key: string, state: CacheEntryState): Promise<void>`
    - `getPath(key: string): string | null` (touches `lastAccessedAt`)
    - `readBuffer(key: string): Promise<Uint8Array | null>`
    - `remove(key: string): Promise<void>`
    - `evictIfNeeded(): Promise<string[]>` (returns evicted keys)
    - `clearClean(): Promise<number>` (returns evicted count; preserves dirty/uploading)
    - `getStats(): CacheStats`

- [ ] **Step 1: Write the failing tests**

In `desktop/daemon/__tests__/diskCache.test.ts`:
- Writing clean entries beyond `maxBytes` evicts oldest-accessed clean entries first.
- **Review Focus #1:** `dirty` and `uploading` entries are NEVER evicted even when total size exceeds `maxBytes`; a single clean entry larger than `maxBytes` can be stored temporarily and is evicted on the next `evictIfNeeded()` once marked clean and not pinned active; `clearClean()` removes only clean files and keeps dirty files intact.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run desktop/daemon/__tests__/diskCache.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `desktop/daemon/diskCache.ts`**

Sanitize cache keys to safe filenames (`encodeURIComponent` / SHA-256 hash), store files on disk inside `cacheDir`, track metadata (`size`, `state`, `lastAccessedAt`, `activeReaders`) in memory + persisted `cache-meta.json` manifest, and enforce strict clean-only LRU eviction.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run desktop/daemon/__tests__/diskCache.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add desktop/daemon/diskCache.ts desktop/daemon/__tests__/diskCache.test.ts
git commit -m "feat(desktop): add smart LRU SSD disk cache protecting dirty uploads"
```

---

### Task 2: Windows-Compatible WebDAV Server (`desktop/daemon/webdavServer.ts`)

**Files:**
- Create: `desktop/daemon/osJunkFilter.ts`
- Create: `desktop/daemon/webdavXml.ts`
- Create: `desktop/daemon/webdavServer.ts`
- Test: `desktop/daemon/__tests__/webdavServer.test.ts`

**Interfaces:**
- Consumes: `LocalDiskCache` (Task 1), `TeleCloudIndex`, `DriveItem`, `TelegramTransport` (`src/types/drive.ts`), `indexSync.ts`, `crypto.ts`
- Produces:
  - `VIRTUAL_FREE_SPACE_BYTES = 10_995_116_277_760` (`10 TB`)
  - `isOsJunkPath(urlPath: string): boolean`
  - `class TeleCloudWebDavServer`:
    - `constructor(opts: WebDavServerOptions)` (accepts `getIndex`, `setIndex`, `transport`, `cache`, `isOnline`, `getVaultState`, `onMutated`)
    - `handleRequest(req: IncomingMessage, res: ServerResponse, subPath: string): Promise<void>`
    - `flushPendingWrites(): Promise<void>`

- [ ] **Step 1: Write the failing HTTP WebDAV integration tests**

In `desktop/daemon/__tests__/webdavServer.test.ts` (spinning up a real Node `http.Server` on `127.0.0.1:0` with `MockTelegramTransport` + temp `LocalDiskCache`):
- `OPTIONS /dav/` returns `DAV: 1, 2`, `MS-Author-Via: DAV`, and `LOCK`/`UNLOCK` in `Allow`.
- `PROPFIND /dav/` (Depth 1) returns `207 Multi-Status` XML listing root folders/files and `10995116277760` (`10 TB`) in `quota-available-bytes`.
- `GET` with `Range: bytes=0-4` returns `206 Partial Content` with exact 5-byte slice and `Content-Range`.
- **Review Focus #2:** `PUT` 0-byte → `LOCK` → `PUT` payload → `UNLOCK` uploads exactly 1 message to Telegram (not 2); `PUT /dav/Thumbs.db` & `PUT /dav/desktop.ini` & `PUT /dav/~$doc.docx` return `201` in memory without touching `TeleCloudIndex` or Telegram!
- **Review Focus #3:** `DELETE /dav/Hosgeldiniz.txt` soft-deletes (`trashedAt !== null`) and keeps Telegram chunk intact; `PUT` overwrite preserves `item.id` & `starred` and deletes old Telegram message after new upload completes; `MKCOL` + `MOVE` renames/moves cleanly.
- **Review Focus #4:** When Vault is unlocked & mounted (`mountVault: true`), `PUT /dav/Kasa/secret.txt` stores `TCV1` ciphertext on SSD cache (raw disk bytes start with `TCV1` and do not contain plaintext) and `GET /dav/Kasa/secret.txt` returns plaintext; when `isOnline() === false`, `PUT`/`MKCOL`/`DELETE` return `503` while cached `GET` returns `200`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run desktop/daemon/__tests__/webdavServer.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `osJunkFilter.ts`, `webdavXml.ts`, and `webdavServer.ts`**

Implement RFC 4918 XML responses, path-to-`DriveItem` resolver (including virtual `/Kasa` root when Vault unlocked & mounted), in-memory lock table (`opaquelocktoken:...`), write-back staging buffer (flushing on `UNLOCK` or 400ms idle debounce), HTTP `Range` streaming, `TCV1`-encrypted SSD caching for Vault items, soft-delete on `DELETE`, and offline `503` write guard.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run desktop/daemon/__tests__/webdavServer.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add desktop/daemon/osJunkFilter.ts desktop/daemon/webdavXml.ts desktop/daemon/webdavServer.ts desktop/daemon/__tests__/webdavServer.test.ts
git commit -m "feat(desktop): implement Windows-compatible WebDAV server with Range, LOCK/UNLOCK, Vault TCV1 cache, and soft-delete"
```

---

### Task 3: Mount Manager & Windows WebClient Helpers (`desktop/daemon/mountManager.ts`)

**Files:**
- Create: `desktop/daemon/mountManager.ts`
- Test: `desktop/daemon/__tests__/mountManager.test.ts`

**Interfaces:**
- Consumes: `node:child_process`, `node:os`
- Produces:
  - `MountStatus = { mounted: boolean; driveLetter: string | null; webdavUrl: string; platform: string; webClientRunning: boolean | null; fileSizeLimitBytes: number | null; availableDriveLetters: string[] }`
  - `class MountManager`:
    - `constructor(webdavUrl: string, deps?: MountManagerDeps)` (injectable `execCommand` and `platform` for deterministic unit tests)
    - `getStatus(): Promise<MountStatus>`
    - `mount(driveLetter?: string): Promise<MountStatus>` (defaults to `'T'` or first free letter)
    - `unmount(): Promise<MountStatus>`
    - `getRaiseLimitCommand(): string` (PowerShell elevation command setting `FileSizeLimitInBytes = 0xffffffff` and restarting `WebClient`)

- [ ] **Step 1: Write the failing tests**

In `desktop/daemon/__tests__/mountManager.test.ts`:
- Parses used Windows drive letters and recommends `'T'` when free (or `'Z'` if `'T'` is taken).
- `mount('T')` invokes `net use T: http://127.0.0.1:47821/dav /persistent:no` and updates status; `unmount()` invokes `net use T: /delete /yes`.
- Parses `WebClient` running state and `FileSizeLimitInBytes` registry hex/decimal value (`50000000` vs `4294967295`).
- On macOS/Linux returns mount URL command cleanly without calling `net use`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run desktop/daemon/__tests__/mountManager.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `desktop/daemon/mountManager.ts`**

Validate drive letter strictly (`^[A-Z]$`) to prevent shell injection, use `execFile` (never raw shell string interpolation for `net.exe`), detect `WebClient` status & `FileSizeLimitInBytes`, and return clean status object.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run desktop/daemon/__tests__/mountManager.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add desktop/daemon/mountManager.ts desktop/daemon/__tests__/mountManager.test.ts
git commit -m "feat(desktop): add Windows/macOS/Linux mount manager and WebClient limit diagnostics"
```

---

### Task 4: Local Daemon Server, Control API & 15s Pull-Merge-Push Sync

**Files:**
- Create: `desktop/daemon/server.ts`
- Create: `desktop/daemon/index.ts`
- Modify: `package.json` (add `"drive:daemon"` script using `tsx`)
- Test: `desktop/daemon/__tests__/daemonServer.test.ts`

**Interfaces:**
- Consumes: `LocalDiskCache`, `TeleCloudWebDavServer`, `MountManager`, `MockTelegramTransport`, `GramJsTransport`, `indexSync.ts`
- Produces:
  - `class TeleCloudDaemon`:
    - `start(): Promise<{ port: number; baseUrl: string; webdavUrl: string; token: string }>`
    - `stop(): Promise<void>` (flushes writes, unmounts drive, stops 15s sync timer, closes HTTP server)
    - Loopback HTTP Control API under `/_telecloud/*`:
      - `GET /_telecloud/status` (auth state, mount status, cache stats, sync status, `mountVault`)
      - `POST /_telecloud/mount` (`{ driveLetter? }`)
      - `POST /_telecloud/unmount`
      - `POST /_telecloud/cache/limit` (`{ maxBytes }`)
      - `POST /_telecloud/cache/clear`
      - `POST /_telecloud/vault/mount` (`{ enabled, password? }`)
      - `POST /_telecloud/sync` (manual pull-merge-push sync)
      - `POST /_telecloud/login/demo` (for dev/demo testing)

- [ ] **Step 1: Write the failing tests**

In `desktop/daemon/__tests__/daemonServer.test.ts`:
- Starts daemon strictly on `127.0.0.1:0`, verifies `/_telecloud/status` returns mount + cache + sync info and `/dav/` responds to `PROPFIND`.
- **Review Focus #5:** Remote index change on transport is pulled and merged cleanly on `POST /_telecloud/sync` without losing local items; `POST /_telecloud/mount` & `stop()` cleanly unmount the drive on shutdown.
- `POST /_telecloud/cache/limit` and `POST /_telecloud/cache/clear` update `LocalDiskCache` stats.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run desktop/daemon/__tests__/daemonServer.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `desktop/daemon/server.ts`, `desktop/daemon/index.ts`, and add `tsx` devDependency + `"drive:daemon"` script**

Bind strictly to `127.0.0.1`, add CORS allowlist strictly for `http://localhost:*`, `http://127.0.0.1:*`, `tauri://localhost`, `http://tauri.localhost`, run 15s pull-merge-push interval, and hook `SIGINT`/`SIGTERM` for graceful flush + unmount.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run desktop/daemon/__tests__/daemonServer.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add desktop/daemon/server.ts desktop/daemon/index.ts desktop/daemon/__tests__/daemonServer.test.ts package.json package-lock.json
git commit -m "feat(desktop): add TeleCloud local daemon with Control API, 15s pull-merge-push sync, and graceful unmount"
```

---

### Task 5: React Desktop Virtual Drive Panel & Daemon Client

**Files:**
- Create: `src/lib/daemonClient.ts`
- Create: `src/components/VirtualDrivePanel.tsx`
- Modify: `src/lib/i18n.ts` (add TR/EN keys for Virtual Drive panel)
- Modify: `src/components/DriveLayout.tsx` (show Virtual Drive nav tab/panel when local daemon or Tauri desktop is detected)
- Test: `src/components/__tests__/VirtualDrivePanel.test.tsx`

**Interfaces:**
- Consumes: `/_telecloud/*` Control API (Task 4), `useDriveStore`, `t` (`src/lib/i18n.ts`), `src/lib/motion.ts`
- Produces:
  - `src/lib/daemonClient.ts`: `detectLocalDaemon()`, `fetchDaemonStatus()`, `mountVirtualDrive()`, `unmountVirtualDrive()`, `setDaemonCacheLimit()`, `clearDaemonCache()`, `toggleDaemonVaultMount()`, `triggerDaemonSync()`
  - `VirtualDrivePanel`: Animated Telegram-styled control panel with 1-click Mount/Unmount `T:` button, drive letter selector, SSD cache usage progress bar + limit selector (`512 MB / 1 GB / 2 GB / 5 GB`), Clear Cache button, `T:\Kasa` toggle, and Windows 4 GB WebClient limit helper card.

- [ ] **Step 1: Write the failing component test**

In `src/components/__tests__/VirtualDrivePanel.test.tsx`:
- Renders mounted/unmounted state, shows Windows 50 MB WebClient warning when `fileSizeLimitBytes < 4_000_000_000`, clicking Mount calls `mountVirtualDrive('T')`, clicking Clear Cache calls `clearDaemonCache()`, and clicking `2 GB` updates cache limit.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/VirtualDrivePanel.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `daemonClient.ts`, `VirtualDrivePanel.tsx`, i18n keys, and wire into `DriveLayout.tsx`**

Match our exact Telegram glassmorphism & Framer Motion spring aesthetics. Auto-detect local daemon cleanly without noisy errors when running as a regular Web/Mobile PWA.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run`
Expected: All test suites PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/daemonClient.ts src/components/VirtualDrivePanel.tsx src/components/__tests__/VirtualDrivePanel.test.tsx src/lib/i18n.ts src/components/DriveLayout.tsx
git commit -m "feat(ui): add animated Virtual Drive (T:) control panel and local daemon client"
```

---

### Task 6: Tauri 2 Desktop App Shell & System Tray (`src-tauri/`)

**Files:**
- Create: `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/icons/icon.ico`, `src-tauri/icons/icon.png`
- Modify: `package.json` (add `"tauri:dev"` and `"tauri:build"` scripts)

**Interfaces:**
- Consumes: Vite production build (`dist/`), Nano Banana logo (`public/pwa-512x512.png`), local daemon (`desktop/daemon/index.ts`)
- Produces: Native Windows/macOS/Linux Tauri 2 desktop app with system tray (`TeleCloud'u Aç`, `T: Diskini Bağla / Ayır`, `Çıkış`), close-to-tray behavior, and clean exit unmount.

- [ ] **Step 1: Generate `.ico` + `.png` desktop icons from Nano Banana logo and scaffold `src-tauri/`**

Generate crisp multi-resolution `src-tauri/icons/icon.ico` and `icon.png` from `public/pwa-512x512.png`. Create `src-tauri/Cargo.toml` (`tauri` v2 with `tray-icon` and `image-png` features), `tauri.conf.json` (pointing to `../dist` and `http://localhost:5174` devUrl), `capabilities/default.json`, `src/main.rs`, and `src/lib.rs` (spawning system tray menu, window toggle, and clean daemon process lifecycle on exit).

- [ ] **Step 2: Verify Rust compilation (`cargo check`), full JS/TS test suite (`npm test`), and production frontend build (`npm run build`)**

Run:
- `cd src-tauri && cargo check` → Expected: compiles with 0 errors.
- `npm test` → Expected: all test suites PASS.
- `npm run build` → Expected: clean production build.

- [ ] **Step 3: Commit**

```bash
git add src-tauri/ package.json
git commit -m "feat(desktop): add Tauri 2 desktop shell with Nano Banana system tray and daemon lifecycle"
```
