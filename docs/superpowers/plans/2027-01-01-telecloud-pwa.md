# TeleCloud Faz 1 (Web + Mobil PWA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build TeleCloud Phase 1 — a zero-backend, zero-jargon Web + Mobile PWA cloud drive backed by the user's own Telegram account with `TeleCloud Index v1` sync, >1.9 GB chunking, and `TCV1` framed AES-256-GCM Vault encryption.

**Architecture:** Pure static React 19 + TypeScript + Vite + Tailwind CSS v4 PWA hosted at \$0 cost. The browser connects directly to Telegram via GramJS MTProto WebSocket (with a deterministic `MockTelegramTransport` for tests and instant Demo mode), caches index/thumbnails in IndexedDB, encrypts Vault items client-side with Web Crypto `TCV1`, and stores files + a pinned `telecloud-index.json` inside a single private `TeleCloud Drive` channel.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, GramJS (`telegram`), `idb`, Web Crypto API, `vite-plugin-pwa`, Lucide React icons, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2027-01-01-telecloud-design.md`

## Global Constraints

- **\$0 server cost:** No backend server, relay, or database; 100% static build output.
- **No technical jargon in main UI:** Never display `MTProto`, `api_hash`, `StringSession`, or `messageId` on primary user screens (keep `api_id`/`api_hash` overrides strictly inside Settings → Gelişmiş or unconfigured-env setup screen).
- **Language:** Turkish (`tr`) default, English (`en`) supported.
- **Telegram safety:** Max 3 concurrent transfers; strictly honor `FLOOD_WAIT_X` wait durations.
- **Chunk limit:** Split uploads above `1_900 * 1024 * 1024` bytes (1.9 GB) into sequential chunks.
- **Vault security:** Never transmit Vault password or plaintext Vault filenames/thumbnails to Telegram or any server; PBKDF2-SHA256 with `310_000` iterations and `TCV1` 4 MB AES-256-GCM frames.
- **Offline mode:** Read-only browsing of cached index & thumbnails; block write mutations cleanly when offline.
- **Project directory:** `C:\Users\Asus\.gemini\antigravity\scratch\telecloud`

## Review Focus

1. **Tampered/truncated `TCV1` payload or wrong Vault password** → `decryptVaultBuffer` / `verifyVaultCanary` must fail with typed `VaultError` without leaking partial bytes (pinned in Task 2).
2. **Cross-device delete resurrection** → Permanently deleting an item on Device A must stay deleted when merged with an older index from Device B, while tombstones older than 30 days are pruned (pinned in Task 3).
3. **Circular folder move** → Moving a folder into itself or one of its own descendants must throw/reject rather than corrupting the tree (pinned in Task 3).
4. **Mid-transfer `FLOOD_WAIT_X` error** → TransferQueue must pause/wait and automatically retry instead of failing the upload or hammering Telegram (pinned in Task 5).
5. **Offline mutation & missing `VITE_TELEGRAM_API_ID`** → Offline mutations must be rejected with a clear localized message while cached reads still work (Task 6); missing env credentials must render the friendly setup + Demo Mode screen without crashing (Task 7).

---

### Task 1: Project Scaffold, Core Types, and i18n

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.env.example`, `.gitignore`, `src/index.css`
- Create: `src/types/drive.ts`
- Create: `src/lib/i18n.ts`
- Test: `src/lib/__tests__/i18n.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `src/types/drive.ts`: `DriveItem`, `DriveChunk`, `Tombstone`, `VaultConfig`, `TeleCloudIndex`, `CaptionMeta`, `TransferJob`, `TransferStatus`, `TelegramTransport`, `AuthState`, `Locale`
  - `src/lib/i18n.ts`: `t(key: TranslationKey, locale?: Locale, params?: Record<string, string | number>): string`, `DEFAULT_LOCALE: 'tr'`

- [ ] **Step 1: Initialize project scaffold & git repo**

Create `package.json` with React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `zustand`, `idb`, `telegram`, `lucide-react`, `vite-plugin-pwa`, `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `fake-indexeddb`. Add `tsconfig.json`, `vite.config.ts` (with Node polyfills/aliases needed for GramJS in browser, PWA manifest config, and Vitest `jsdom` config), `index.html`, `.env.example` (`VITE_TELEGRAM_API_ID=`, `VITE_TELEGRAM_API_HASH=`), `.gitignore`, and `src/index.css`. Run `npm install` and `git init`.

- [ ] **Step 2: Write the failing i18n test**

In `src/lib/__tests__/i18n.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { t, DEFAULT_LOCALE, TRANSLATIONS } from '../i18n';

describe('i18n', () => {
  it('defaults to Turkish and interpolates params', () => {
    expect(DEFAULT_LOCALE).toBe('tr');
    expect(t('transfer.floodWait', 'tr', { seconds: 15 })).toContain('15');
    expect(t('nav.myFiles', 'en')).toBe('My Files');
  });

  it('has identical key sets for tr and en and avoids banned jargon in primary UI keys', () => {
    expect(Object.keys(TRANSLATIONS.tr).sort()).toEqual(Object.keys(TRANSLATIONS.en).sort());
    const primaryKeys = Object.entries(TRANSLATIONS.tr).filter(([k]) => !k.startsWith('settings.advanced'));
    for (const [, val] of primaryKeys) {
      expect(val).not.toMatch(/MTProto|api_hash|StringSession|messageId/i);
    }
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/lib/__tests__/i18n.test.ts`
Expected: FAIL (module `../i18n` not found)

- [ ] **Step 4: Implement `src/types/drive.ts` and `src/lib/i18n.ts`**

Define exact `TeleCloud Index v1` types (`version: 1`, `updatedAt`, `deviceId`, `vaultConfig`, `items`, `tombstones`), `CaptionMeta` (normal vs vault union), `TransferJob`, and `TelegramTransport` interface. Implement complete `tr` and `en` dictionaries in `src/lib/i18n.ts` with parameter interpolation `{param}`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/lib/__tests__/i18n.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add .
git commit -m "chore: scaffold TeleCloud PWA with core types and TR/EN i18n"
```

---

### Task 2: `TCV1` Framed Vault Encryption (`src/lib/crypto.ts`)

**Files:**
- Create: `src/lib/crypto.ts`
- Test: `src/lib/__tests__/crypto.test.ts`

**Interfaces:**
- Consumes: `VaultConfig` from `src/types/drive.ts`
- Produces:
  - `TCV1_MAGIC = 'TCV1'`, `TCV1_DEFAULT_FRAME_SIZE = 4 * 1024 * 1024`, `PBKDF2_ITERATIONS = 310_000`
  - `class VaultError extends Error { readonly code: 'WRONG_PASSWORD' | 'INVALID_FORMAT' | 'CORRUPTED_FRAME' }`
  - `createVaultConfig(password: string, iterations?: number): Promise<{ config: VaultConfig; masterKey: CryptoKey }>`
  - `unlockVault(password: string, config: VaultConfig): Promise<CryptoKey>`
  - `encryptVaultMetadata(masterKey: CryptoKey, meta: { name: string; mimeType: string; thumbnailBase64?: string }): Promise<string>`
  - `decryptVaultMetadata(masterKey: CryptoKey, encryptedMeta: string): Promise<{ name: string; mimeType: string; thumbnailBase64?: string }>`
  - `encryptVaultBuffer(masterKey: CryptoKey, plain: Uint8Array, frameSize?: number): Promise<Uint8Array>`
  - `decryptVaultBuffer(masterKey: CryptoKey, cipher: Uint8Array): Promise<Uint8Array>`

- [ ] **Step 1: Write the failing tests**

In `src/lib/__tests__/crypto.test.ts`:
- `createVaultConfig` + `unlockVault` succeeds with right password and throws `VaultError('WRONG_PASSWORD')` with wrong password (use fast iteration override e.g. `1000` in unit test, and separately assert `PBKDF2_ITERATIONS === 310_000`).
- `encryptVaultMetadata` / `decryptVaultMetadata` round-trips `{ name, mimeType }` and hides plaintext name in output.
- `encryptVaultBuffer` / `decryptVaultBuffer` round-trips multi-frame data (e.g. 250 KB with `frameSize = 64 * 1024` -> 4 frames), verifies `TCV1` header magic bytes.
- **Review Focus #1:** flipping a byte in frame 2 throws `VaultError('CORRUPTED_FRAME')`; truncating header/payload throws `VaultError('INVALID_FORMAT')`; decrypting with wrong key throws `VaultError('CORRUPTED_FRAME')`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/__tests__/crypto.test.ts`
Expected: FAIL (module `../crypto` not found)

- [ ] **Step 3: Implement `src/lib/crypto.ts`**

Use Web Crypto API (`crypto.subtle`):
- `PBKDF2` (`SHA-256`, default `310_000` iterations) derives an AES-256-GCM master key (or HKDF base key) from password + 16-byte random salt.
- Canary: encrypt known token `'TELECLOUD_VAULT_OK_V1'` with master key; `unlockVault` decrypts and checks equality.
- `TCV1` binary layout: `[4B magic 'TCV1'][16B fileSalt][4B uint32BE frameSize][4B uint32BE totalFrames]`, followed by `totalFrames` frames of `[4B uint32BE cipherLen][cipherBytes]`. Per-frame 12-byte nonce derived deterministically from `SHA-256(fileSalt || uint32BE(frameIndex)).slice(0, 12)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/__tests__/crypto.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/crypto.ts src/lib/__tests__/crypto.test.ts
git commit -m "feat(crypto): implement TCV1 framed AES-256-GCM Vault encryption"
```

---

### Task 3: `TeleCloud Index v1` Engine & IndexedDB Cache

**Files:**
- Create: `src/lib/indexSync.ts`
- Create: `src/lib/cache.ts`
- Test: `src/lib/__tests__/indexSync.test.ts`
- Test: `src/lib/__tests__/cache.test.ts`

**Interfaces:**
- Consumes: `TeleCloudIndex`, `DriveItem`, `CaptionMeta` from `src/types/drive.ts`
- Produces:
  - `src/lib/indexSync.ts`:
    - `TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000`
    - `createEmptyIndex(deviceId: string): TeleCloudIndex`
    - `upsertItem(index: TeleCloudIndex, item: DriveItem): TeleCloudIndex`
    - `moveItem(index: TeleCloudIndex, itemId: string, newParentId: string, now?: number): TeleCloudIndex` (throws if moving folder into itself or descendant)
    - `trashItem(index: TeleCloudIndex, itemId: string, now?: number): TeleCloudIndex`
    - `restoreItem(index: TeleCloudIndex, itemId: string, now?: number): TeleCloudIndex`
    - `permanentlyDeleteItem(index: TeleCloudIndex, itemId: string, now?: number): { index: TeleCloudIndex; removedMessageIds: number[] }`
    - `mergeIndexes(local: TeleCloudIndex, remote: TeleCloudIndex, now?: number): TeleCloudIndex`
    - `serializeCaption(meta: CaptionMeta): string`
    - `parseCaption(caption: string): CaptionMeta | null`
    - `rebuildIndexFromCaptions(messages: Array<{ messageId: number; size: number; caption: string; date: number }>, deviceId: string): TeleCloudIndex`
    - `getBreadcrumbs(index: TeleCloudIndex, folderId: string): Array<{ id: string; name: string }>`
    - `searchItems(index: TeleCloudIndex, query: string, includeVault?: boolean): DriveItem[]`
  - `src/lib/cache.ts`:
    - `saveCachedIndex(index: TeleCloudIndex): Promise<void>`
    - `loadCachedIndex(): Promise<TeleCloudIndex | null>`
    - `saveThumbnail(itemId: string, blob: Blob): Promise<void>`
    - `loadThumbnail(itemId: string): Promise<Blob | null>`
    - `saveSession(session: string): Promise<void>`
    - `loadSession(): Promise<string | null>`
    - `clearAllCache(): Promise<void>`

- [ ] **Step 1: Write the failing tests**

In `src/lib/__tests__/indexSync.test.ts`:
- CRUD: create folder, upsert file, rename, star, trash, restore, permanent delete returns `removedMessageIds` and adds tombstone.
- **Review Focus #2:** `mergeIndexes` where Device A permanently deleted `item-1` at `t=2000` and Device B still has `item-1` (`updatedAt=1000`) → `item-1` stays deleted; tombstones older than `30` days are pruned; newer updates from either side win.
- **Review Focus #3:** `moveItem` rejects moving folder `A` into `A` or into child `B` of `A` with an error.
- `serializeCaption` / `parseCaption`: normal file includes `pid` & `name`; Vault file omits `name` and sets `vault: 1`.
- `rebuildIndexFromCaptions`: reconstructs multi-part normal files (`part: 0, total: 2`) and Vault items (`isVault: true`) with sorted chunks.

In `src/lib/__tests__/cache.test.ts` (using `fake-indexeddb/auto`):
- Save and load `TeleCloudIndex`, thumbnail `Blob`, and session string; `clearAllCache` wipes all three.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/__tests__/indexSync.test.ts src/lib/__tests__/cache.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/lib/indexSync.ts` and `src/lib/cache.ts`**

Implement pure immutable index operations in `indexSync.ts` and `idb` database (`telecloud-db`, stores: `meta`, `thumbnails`) in `cache.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/__tests__/indexSync.test.ts src/lib/__tests__/cache.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/indexSync.ts src/lib/cache.ts src/lib/__tests__/indexSync.test.ts src/lib/__tests__/cache.test.ts
git commit -m "feat(index): add TeleCloud Index v1 sync engine, tombstones, and IndexedDB cache"
```

---

### Task 4: Telegram Transport Layer (`MockTelegramTransport` & `GramJsTransport`)

**Files:**
- Create: `src/lib/telegram/errors.ts`
- Create: `src/lib/telegram/mockTransport.ts`
- Create: `src/lib/telegram/gramJsTransport.ts`
- Test: `src/lib/telegram/__tests__/transport.test.ts`

**Interfaces:**
- Consumes: `TelegramTransport`, `TeleCloudIndex` from `src/types/drive.ts`
- Produces:
  - `src/lib/telegram/errors.ts`: `FloodWaitError` (`seconds: number`), `parseTelegramError(err: unknown): Error`
  - `src/lib/telegram/mockTransport.ts`: `class MockTelegramTransport implements TelegramTransport` (supports simulated latency, optional injected `FloodWaitError` for testing, pre-seeded demo files)
  - `src/lib/telegram/gramJsTransport.ts`: `class GramJsTransport implements TelegramTransport` (real browser WebSocket MTProto via `telegram` package: phone code, 2FA, QR login, `telecloud:v1` channel discovery/creation, upload/download with progress callback, pinned `telecloud-index.json` read/write, message listing & deletion)

- [ ] **Step 1: Write the failing tests**

In `src/lib/telegram/__tests__/transport.test.ts`:
- `parseTelegramError` extracts `FloodWaitError(42)` from GramJS-style `FLOOD_WAIT_42` messages and `{ seconds: 42 }` error objects.
- `MockTelegramTransport` supports login flow, `ensureStorageChannel()` idempotency, `uploadFile()` + `downloadFile()` byte-for-byte round-trip with progress callbacks, `savePinnedIndex()` + `loadPinnedIndex()`, `listChannelMessages()`, and `deleteMessages()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/telegram/__tests__/transport.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `errors.ts`, `mockTransport.ts`, and `gramJsTransport.ts`**

Implement `FloodWaitError` parser, full in-memory `MockTelegramTransport`, and `GramJsTransport` using `TelegramClient`, `StringSession`, `Api.channels.CreateChannel` (`about: 'telecloud:v1'`), `client.sendFile`, `client.downloadMedia`, `client.pinMessage`, and `client.deleteMessages`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/telegram/__tests__/transport.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/telegram/
git commit -m "feat(telegram): add TelegramTransport with Mock and GramJS browser MTProto implementations"
```

---

### Task 5: Transfer Queue, >1.9 GB Chunking & Browser Download Strategy

**Files:**
- Create: `src/lib/transferQueue.ts`
- Create: `src/lib/downloadHelper.ts`
- Test: `src/lib/__tests__/transferQueue.test.ts`

**Interfaces:**
- Consumes: `TelegramTransport`, `DriveItem`, `TransferJob` from `src/types/drive.ts`; `encryptVaultBuffer`, `decryptVaultBuffer` from `src/lib/crypto.ts`; `FloodWaitError` from `src/lib/telegram/errors.ts`; `serializeCaption` from `src/lib/indexSync.ts`
- Produces:
  - `CHUNK_SIZE_BYTES = 1_900 * 1024 * 1024`
  - `MAX_CONCURRENT_TRANSFERS = 3`
  - `class TransferQueue` with methods:
    - `enqueueUpload(opts: { file: Blob; name: string; mimeType: string; parentId: string; isVault: boolean; vaultKey?: CryptoKey; chunkSizeBytes?: number }): string`
    - `enqueueDownload(opts: { item: DriveItem; vaultKey?: CryptoKey; resolvedName?: string }): string`
    - `pause(jobId: string): void`
    - `resume(jobId: string): void`
    - `cancel(jobId: string): void`
    - `subscribe(listener: (jobs: TransferJob[]) => void): () => void`
  - `src/lib/downloadHelper.ts`: `detectDownloadStrategy(userAgent?: string, hasFilePicker?: boolean): 'file-picker' | 'sw-stream' | 'blob-warn'`, `saveBlobToDevice(blob: Blob, filename: string): Promise<void>`

- [ ] **Step 1: Write the failing tests**

In `src/lib/__tests__/transferQueue.test.ts`:
- Concurrency cap: enqueuing 5 uploads runs at most `3` simultaneously.
- Chunk splitting & reassembly: uploading a 10 KB blob with `chunkSizeBytes = 4096` creates 3 Telegram messages (`part: 0, 1, 2`, `total: 3`), produces a `DriveItem` with 3 chunks, and downloading reassembles the exact original 10 KB bytes.
- Vault pipeline: uploading with `isVault: true` encrypts bytes (`TCV1`) and uses opaque caption without filename; downloading decrypts back to exact original bytes.
- **Review Focus #4:** When transport throws `FloodWaitError(1)` on first attempt, job enters `'flood_wait'` status with `retryAfterSeconds: 1`, waits, retries automatically, and completes with `'completed'`.
- `detectDownloadStrategy` returns `'file-picker'` when `showSaveFilePicker` exists, `'sw-stream'` on Firefox/Android, and `'blob-warn'` on iOS Safari.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/__tests__/transferQueue.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/lib/transferQueue.ts` and `src/lib/downloadHelper.ts`**

Implement queue scheduler, chunk slicer, optional `TCV1` encrypt/decrypt, pause/resume flags checked between chunks, `FloodWaitError` backoff timer, and browser download helper.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/__tests__/transferQueue.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/transferQueue.ts src/lib/downloadHelper.ts src/lib/__tests__/transferQueue.test.ts
git commit -m "feat(transfer): add concurrent transfer queue, 1.9GB chunking, FloodWait backoff, and download helper"
```

---

### Task 6: Zustand Drive Store & Sync Orchestration (`src/store/useDriveStore.ts`)

**Files:**
- Create: `src/store/useDriveStore.ts`
- Test: `src/store/__tests__/useDriveStore.test.ts`

**Interfaces:**
- Consumes: `TelegramTransport`, `indexSync`, `cache`, `crypto`, `TransferQueue`, `i18n`
- Produces:
  - `useDriveStore` Zustand hook exposing:
    - Auth state (`status`, `mode: 'telegram' | 'demo'`, `user`, `loginDemo()`, `loginTelegram(...)`, `logout()`)
    - Drive state (`index`, `currentFolderId`, `activeSection: 'files' | 'starred' | 'vault' | 'trash'`, `searchQuery`, `isOnline`, `isSyncing`, `locale`, `theme`)
    - Vault state (`vaultKey: CryptoKey | null`, `setupVault(password)`, `unlockVaultSession(password)`, `lockVault()`)
    - Actions (`createFolder`, `renameItem`, `moveItem`, `toggleStar`, `trashItem`, `restoreItem`, `permanentlyDeleteItem`, `uploadFiles`, `downloadItem`, `rebuildIndexFromChannel`, `syncNow`)

- [ ] **Step 1: Write the failing tests**

In `src/store/__tests__/useDriveStore.test.ts`:
- `loginDemo()` initializes `MockTelegramTransport`, loads/seeds index, caches to IndexedDB.
- Creating a folder, uploading a file, starring, trashing, restoring, and permanently deleting updates state and syncs pinned index to transport.
- Vault flow: `setupVault('secret123')` unlocks session, `lockVault()` clears `vaultKey`, `unlockVaultSession('wrong')` fails, `unlockVaultSession('secret123')` unlocks.
- **Review Focus #5 (offline):** When `isOnline === false`, reading cached items works, while `createFolder` / `renameItem` / `trashItem` reject with localized offline error message and do not mutate state.
- `logout()` clears `vaultKey`, resets store, and calls `clearAllCache()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/store/__tests__/useDriveStore.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/store/useDriveStore.ts`**

Wire `useDriveStore` with debounced pinned-index sync (1.5s debounce, immediate flush helper for tests), online/offline listener integration, and clean offline write guards.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/store/__tests__/useDriveStore.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/store/useDriveStore.ts src/store/__tests__/useDriveStore.test.ts
git commit -m "feat(store): wire Zustand drive store with debounced sync, Vault session, and offline guard"
```

---

### Task 7: Web + Mobile PWA UI, Media Preview & Build Verification

**Files:**
- Create: `src/components/AuthScreen.tsx`
- Create: `src/components/DriveLayout.tsx`
- Create: `src/components/FileBrowser.tsx`
- Create: `src/components/VaultGate.tsx`
- Create: `src/components/MediaPreviewModal.tsx`
- Create: `src/components/TransferDrawer.tsx`
- Create: `src/components/SettingsModal.tsx`
- Create: `public/icon.svg`
- Modify: `src/App.tsx`, `src/main.tsx`
- Test: `src/components/__tests__/App.test.tsx`

**Interfaces:**
- Consumes: `useDriveStore`, `t` from `src/lib/i18n.ts`, `getBreadcrumbs`/`searchItems` from `src/lib/indexSync.ts`, `detectDownloadStrategy` from `src/lib/downloadHelper.ts`
- Produces: Complete responsive Web + Mobile PWA (`App`) ready for static deployment.

- [ ] **Step 1: Write the failing component tests**

In `src/components/__tests__/App.test.tsx`:
- **Review Focus #5 (missing env):** When `VITE_TELEGRAM_API_ID` is unset, `App` renders the friendly setup notice + "Demo Moduyla Hemen Dene" button without crashing, and clicking Demo Mode opens the drive workspace with Turkish navigation (`Dosyalarım`, `Yıldızlılar`, `Kasa`, `Çöp Kutusu`).
- Creating a folder via UI adds it to the file list immediately.
- Switching language to English updates navigation labels to `My Files`, `Starred`, `Vault`, `Trash`.
- Opening `Kasa` (Vault) prompts for master password setup/unlock.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/App.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement UI components, `App.tsx`, `main.tsx`, and PWA icons**

Build clean, modern, mobile-first Tailwind v4 UI:
- `AuthScreen`: Phone + verification code + 2FA + QR tabs, optional collapsible Advanced (`api_id`/`api_hash`) drawer, missing-env setup hint, and 1-click "Demo Moduyla Dene".
- `DriveLayout`: Desktop sidebar + mobile bottom tab bar, search bar, offline banner, dark/light mode toggle, TR/EN toggle.
- `FileBrowser`: Breadcrumbs, drag-and-drop upload overlay, grid/list view, folder creation modal, rename/move/star/trash/restore/delete/download actions.
- `VaultGate`: First-time password setup or session unlock screen + Lock Vault button.
- `MediaPreviewModal`: Image viewer, audio player, PDF viewer, best-effort MP4/WebM video player with clean download fallback for MKV/AVI or encrypted videos.
- `TransferDrawer`: Bottom-right (desktop) / bottom-sheet (mobile) transfer progress list with pause/resume/cancel and FloodWait countdown.
- `SettingsModal`: Language, theme, Advanced API override, "İndeksi Kanaldan Yeniden Oluştur" button, Sign out.

- [ ] **Step 4: Run full test suite & production build verification**

Run: `npx vitest run`
Expected: All test suites PASS (0 failures).

Run: `npm run build`
Expected: Clean TypeScript + Vite + PWA production build (`dist/` created with `manifest.webmanifest` and service worker).

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat(ui): complete TeleCloud Faz 1 Web + Mobile PWA interface and media preview"
```
