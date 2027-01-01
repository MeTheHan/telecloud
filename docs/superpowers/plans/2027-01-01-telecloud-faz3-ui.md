# TeleCloud Faz 3 — Tam Telegram Seviyesi UI/UX & Modüller Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the shared TeleCloud React/TypeScript web & mobile PWA (which also powers the Tauri 2 desktop shell) to true Telegram-grade modularity, smoothness, and polish — adding Media Gallery, Recent, Storage Breakdown, Web Virtual Drive bridge, real lazy thumbnails, clean cards with custom context menu & multi-select, Pro Lightbox with File Details drawer, `Ctrl+K` Command Palette, redesigned Login hierarchy, and security/mobile touch fixes.

**Architecture:** All state extensions (sorting, multi-select, batch operations, details drawer, command palette, media filter, custom-only API credential reader) live in `useDriveStore.ts` while keeping `TeleCloud Index v1` 100% backward-compatible. Real image thumbnails flow through a dedicated LRU + IndexedDB (non-Vault only) pipeline (`src/lib/thumbnails.ts`) with strict RAM-only cleanup on Vault lock/logout. New UI modules (`MediaGalleryView`, `RecentView`, `StorageBreakdownWidget`, `WebVirtualDriveBridge`, `ContextMenu`, `BulkActionBar`, `FileDetailsDrawer`, `CommandPalette`) compose cleanly inside `DriveLayout` and `FileBrowser`.

**Tech Stack:** React 19, TypeScript 5.7, Tailwind CSS v4, Framer Motion, Zustand, Lucide React, IndexedDB (`idb`), Vitest + React Testing Library.

**Spec:** `C:\Users\Asus\.gemini\antigravity\brain\c4f66748-438b-42c4-989c-4abe0022a75d\telecloud-faz3-ui-design.md`

## Global Constraints

- `TeleCloud Index v1` schema and pinned Telegram channel serialization MUST remain 100% backward-compatible.
- `$0` server cost: zero external backend services or databases added.
- Vault security invariant: `isVault: true` image thumbnails MUST NEVER be written to IndexedDB; they live strictly in RAM while unlocked and MUST be revoked via `URL.revokeObjectURL` on `lockVault()` and `logout()`.
- `emptyTrash()` MUST delete ONLY currently visible trashed items; when `vaultKey === null`, locked Vault items in Trash MUST remain untouched and a clear notice must be shown if any exist.
- Trash banner copy MUST be honest ("stored until you permanently delete or empty trash") — never falsely claim automatic 30-day purging.
- `desktop/daemon/server.ts` loopback CORS security MUST NOT be weakened; `fetchDaemonStatus()` auto-probe runs ONLY in Tauri (`isTauriDesktop()`) or on `localhost`/`127.0.0.1`, never firing failing localhost requests on live HTTPS web.
- Built-in `VITE_TELEGRAM_API_ID` / `VITE_TELEGRAM_API_HASH` MUST NEVER be prefilled in visible `SettingsModal` inputs.
- Mobile touch targets for interactive buttons/menus MUST be at least `44×44px` (`min-w-[44px] min-h-[44px]`), with zero duplicate mobile Upload buttons.
- All animations must use GPU transforms/opacity with `MotionConfig reducedMotion="user"` support.

## Review Focus

1. **Locked Vault items during `emptyTrash()`:** Calling `emptyTrash()` while `vaultKey === null` must permanently delete only non-Vault trashed items and leave trashed Vault items intact in `index.items` and Telegram messages (pinned by Task 1 test).
2. **Vault thumbnail memory & IDB isolation:** Requesting a thumbnail for an `isVault: true` image must NOT call `saveThumbnail()` (IndexedDB), and calling `lockVault()` must revoke and clear all cached Vault object URLs (pinned by Task 2 test).
3. **Built-in API credential non-exposure in Settings:** When only `VITE_TELEGRAM_API_ID` / `VITE_TELEGRAM_API_HASH` env vars are configured (no custom override in `localStorage`), `SettingsModal` inputs must start empty and never render the built-in hash string in DOM (pinned by Task 6 test).
4. **Selection cleanup & batch Vault-boundary safety:** Switching `activeSection` or `currentFolderId` must clear `selectedIds`; `batchMove` must skip or reject cross-boundary Vault moves without corrupting valid items (pinned by Task 1 test).
5. **No localhost probe spam on production HTTPS origin:** When `window.location.hostname` is neither `localhost` nor `127.0.0.1` and `isTauriDesktop()` is false, `DriveLayout` must NOT call `fetchDaemonStatus()` on mount and `vdrive` section must render the Web promo bridge without a dead retry button (pinned by Task 5 test).

---

### Task 1: Store, Types, i18n & Dynamic Document Title

**Files:**
- Modify: `src/types/drive.ts`
- Modify: `src/store/useDriveStore.ts`
- Modify: `src/lib/i18n.ts`
- Modify: `src/App.tsx`
- Create: `src/store/__tests__/faz3Store.test.ts`

**Interfaces:**
- Produces in `src/types/drive.ts`:
  - `DriveSection = 'files' | 'recent' | 'media' | 'starred' | 'vault' | 'trash' | 'vdrive'`
  - `SortField = 'name' | 'updatedAt' | 'size' | 'type'`
  - `SortDirection = 'asc' | 'desc'`
  - `MediaFilter = 'all' | 'image' | 'video'`
- Produces in `src/store/useDriveStore.ts`:
  - `getCustomApiCredentialsOnly(): { apiId: number; apiHash: string } | null`
  - State fields: `sortBy: SortField`, `sortDir: SortDirection`, `selectedIds: string[]`, `detailsItemId: string | null`, `commandPaletteOpen: boolean`, `mediaFilter: MediaFilter`
  - Actions: `setSort(field: SortField, dir?: SortDirection): void`, `toggleSelectItem(id: string): void`, `selectRange(orderedIds: string[], targetId: string): void`, `selectAll(ids: string[]): void`, `clearSelection(): void`, `setDetailsItemId(id: string | null): void`, `setCommandPaletteOpen(open: boolean): void`, `setMediaFilter(filter: MediaFilter): void`, `batchStar(ids: string[], starred: boolean): void`, `batchMove(ids: string[], newParentId: string): void`, `batchTrash(ids: string[]): void`, `batchRestore(ids: string[]): void`, `batchPermanentDelete(ids: string[]): Promise<void>`, `emptyTrash(): Promise<{ deletedCount: number; skippedLockedVaultCount: number }>`

- [ ] **Step 1: Write the failing store tests in `src/store/__tests__/faz3Store.test.ts`**

Write tests covering:
- `test_sort_and_selection_lifecycle`: `setSort('size', 'desc')` updates `sortBy`/`sortDir`; calling `setSort('size')` again toggles direction to `'asc'`; `toggleSelectItem` adds/removes IDs; `selectRange` selects inclusive slice; switching `setSection('recent')` or `setCurrentFolderId('folder-1')` clears `selectedIds`.
- `test_empty_trash_preserves_locked_vault_items`: in demo mode, add a normal trashed file and a Vault trashed file (`isVault: true, trashedAt: Date.now()`), ensure `vaultKey === null`, call `emptyTrash()` → returns `{ deletedCount: 1, skippedLockedVaultCount: 1 }`, normal item removed from `index.items`, locked Vault item STILL present in `index.items`.
- `test_batch_actions_and_vault_boundary`: `batchStar` stars multiple items; `batchTrash` trashes multiple items and clears `selectedIds`; `batchMove` moves valid items to target folder and does not move a Vault item into a non-Vault folder.
- `test_custom_api_credentials_only_never_returns_env`: with empty `localStorage`, `getCustomApiCredentialsOnly()` returns `null` even when env vars exist; after `saveCustomApiCredentials(12345, 'abc')`, returns `{ apiId: 12345, apiHash: 'abc' }`; clearing via `saveCustomApiCredentials(0, '')` returns `null`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/store/__tests__/faz3Store.test.ts`
Expected: FAIL (missing exports / store methods)

- [ ] **Step 3: Implement types, store actions, i18n keys, and dynamic `document.title`**

- Update `src/types/drive.ts` with expanded `DriveSection`, `SortField`, `SortDirection`, `MediaFilter`.
- Update `src/store/useDriveStore.ts` with `getCustomApiCredentialsOnly`, all new state fields & actions (`setSort`, selection helpers, batch helpers, `emptyTrash`, `detailsItemId`, `commandPaletteOpen`, `mediaFilter`), clearing `selectedIds` on `setSection`/`setCurrentFolderId`/`logout`, and invoking thumbnail cleanup hook (placeholder callback/import wired in Task 2).
- Update `src/lib/i18n.ts` with complete TR & EN translations for: `nav.recent`, `nav.media`, `media.*`, `recent.*`, `storage.*`, `sort.*`, `context.*`, `bulk.*`, `details.*`, `palette.*`, `trash.*`, `vdrive.web.*`, `settings.builtInActive`, `settings.resetCustomCreds`, `app.pageTitle`.
- Update `src/App.tsx` with a `useEffect` syncing `document.title = t('app.pageTitle', locale)` whenever `locale` changes.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/store/__tests__/faz3Store.test.ts src/lib/__tests__/i18n.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/types/drive.ts src/store/useDriveStore.ts src/lib/i18n.ts src/App.tsx src/store/__tests__/faz3Store.test.ts
git commit -m "feat(store): add Faz 3 sections, sorting, multi-select, batch ops, and safe emptyTrash"
```

---

### Task 2: Real Client-Side Image Thumbnail Pipeline

**Files:**
- Create: `src/lib/thumbnails.ts`
- Modify: `src/store/useDriveStore.ts` (wire `clearVaultThumbnails()` in `lockVault()` and `clearAllThumbnails()` in `logout()`)
- Create: `src/lib/__tests__/thumbnails.test.ts`

**Interfaces:**
- Consumes: `saveThumbnail`, `loadThumbnail` from `src/lib/cache.ts`; `DriveItem` from `src/types/drive.ts`.
- Produces in `src/lib/thumbnails.ts`:
  - `MAX_THUMBNAIL_SOURCE_BYTES = 10 * 1024 * 1024`
  - `isThumbnailableImage(mime: string, size: number): boolean`
  - `getOrLoadThumbnail(opts: { item: DriveItem; mime: string; fetchBytes: (id: string) => Promise<Uint8Array> }): Promise<string | null>`
  - `clearVaultThumbnails(): void`
  - `clearAllThumbnails(): void`
  - `useItemThumbnail(item: DriveItem, mime: string, enabled?: boolean): { url: string | null; loading: boolean }`

- [ ] **Step 1: Write the failing thumbnail tests in `src/lib/__tests__/thumbnails.test.ts`**

Write tests covering:
- `test_non_vault_image_caches_in_memory_and_idb`: `getOrLoadThumbnail` fetches bytes once for a non-Vault `image/svg+xml`, returns a `blob:` URL, persists via IndexedDB (`loadThumbnail`), and a second call reuses cached URL without calling `fetchBytes` again.
- `test_vault_image_never_persists_to_idb_and_revokes_on_clear`: `getOrLoadThumbnail` for `isVault: true` returns a `blob:` URL, `loadThumbnail` for that key returns `null`, and calling `clearVaultThumbnails()` invokes `URL.revokeObjectURL` and evicts the Vault entry while leaving non-Vault entries intact.
- `test_skips_non_image_or_oversized_files`: returns `null` without calling `fetchBytes` for `application/pdf` or `size > MAX_THUMBNAIL_SOURCE_BYTES`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/__tests__/thumbnails.test.ts`
Expected: FAIL ("Cannot find module '../thumbnails'")

- [ ] **Step 3: Implement `src/lib/thumbnails.ts` and wire `lockVault`/`logout` cleanup in `src/store/useDriveStore.ts`**

- Implement LRU `Map<string, { url: string; isVault: boolean }>` (max 120 entries, evicting oldest with `URL.revokeObjectURL`), in-flight deduplication `Map<string, Promise<string | null>>`, max-3 concurrency queue, optional canvas downscaling (`<= 360px` when `createImageBitmap` and `document.createElement('canvas')` are available, else direct `Blob` for SVG/test env), and React hook `useItemThumbnail` with `IntersectionObserver` support.
- Wire `clearVaultThumbnails()` into `lockVault()` and `clearAllThumbnails()` into `logout()` in `src/store/useDriveStore.ts`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/__tests__/thumbnails.test.ts src/store/__tests__/faz3Store.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/thumbnails.ts src/lib/__tests__/thumbnails.test.ts src/store/useDriveStore.ts
git commit -m "feat(media): add lazy LRU + IDB thumbnail pipeline with RAM-only Vault isolation"
```

---

### Task 3: Context Menu, Bulk Action Bar, File Details Drawer & Pro Lightbox

**Files:**
- Create: `src/components/ContextMenu.tsx`
- Create: `src/components/BulkActionBar.tsx`
- Create: `src/components/FileDetailsDrawer.tsx`
- Modify: `src/components/MediaPreviewModal.tsx`
- Create: `src/components/__tests__/Overlays.test.tsx`

**Interfaces:**
- Consumes: `useDriveStore`, `DriveItem`, `t` from `src/lib/i18n.ts`, `useItemThumbnail` from `src/lib/thumbnails.ts`, motion presets from `src/lib/motion.ts`.
- Produces:
  - `ContextMenu({ item, position, onClose, onRename, onMove, onOpenFolder }: ContextMenuProps)`
  - `BulkActionBar({ items, onRequestBatchMove }: BulkActionBarProps)`
  - `FileDetailsDrawer({ onRename, onMove }: FileDetailsDrawerProps)`
  - `MediaPreviewModal({ orderedPreviewIds?: string[] })` (or reads previewable items in current section/folder from store cleanly so `←`/`→` works from any view including Media Gallery and Recent!)

- [ ] **Step 1: Write the failing overlay tests in `src/components/__tests__/Overlays.test.tsx`**

Write tests covering:
- `test_context_menu_renders_actions_and_opens_details`: rendering `ContextMenu` for a file displays Preview, Download, Details, Star, Move, Rename, Trash; clicking Details sets `detailsItemId` in store and closes menu.
- `test_bulk_action_bar_shows_count_and_triggers_batch_trash`: with 2 selected items, `BulkActionBar` renders count `"2"` and clicking Trash calls `batchTrash` and clears selection.
- `test_file_details_drawer_displays_metadata_and_encryption_badge`: when `detailsItemId` is set, drawer renders filename, MIME, chunk count, and privacy badge (`AES-256-GCM` for Vault, private channel label for normal).
- `test_media_preview_keyboard_navigation_and_copy`: when `previewItemId` is set on a text file, pressing `ArrowRight` advances to next previewable item, and clicking Copy writes text to clipboard (or handles missing clipboard gracefully).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/Overlays.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `ContextMenu.tsx`, `BulkActionBar.tsx`, `FileDetailsDrawer.tsx`, and upgrade `MediaPreviewModal.tsx`**

- `ContextMenu.tsx`: Viewport-clamped spring popover on desktop (`>= sm`), Telegram-style bottom Action Sheet on mobile (`< sm`), closes on Escape / outside click / scroll.
- `BulkActionBar.tsx`: Floating bottom-center glass pill with spring animation, supports Trash mode (`Geri Yükle` / `Kalıcı Sil`) vs normal mode (`Yıldızla`, `Taşı`, `İndir`, `Çöpe Taşı`).
- `FileDetailsDrawer.tsx`: Right-side slide-over glass panel (bottom sheet on mobile) showing thumbnail/icon, exact size, formatted timestamps, folder path, Telegram chunk count, encryption status, and quick action buttons.
- `MediaPreviewModal.tsx`: High-contrast opaque backdrop (`bg-[#050914]/96 backdrop-blur-2xl`) eliminating sidebar bleed-through; `←`/`→` navigation arrows & keyboard shortcuts across sibling previewable files; image zoom controls (`-`, `100%`, `+`, reset, double-click zoom); text/JSON `Copy` button; `Info (i)` button toggling `detailsItemId`; theme-consistent sleek chrome.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/components/__tests__/Overlays.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/ContextMenu.tsx src/components/BulkActionBar.tsx src/components/FileDetailsDrawer.tsx src/components/MediaPreviewModal.tsx src/components/__tests__/Overlays.test.tsx
git commit -m "feat(ui): add custom ContextMenu, BulkActionBar, FileDetailsDrawer, and Pro Lightbox"
```

---

### Task 4: Clean File Browser, Sortable Table, Real Thumbnails, Recent & Media Gallery Views

**Files:**
- Create: `src/components/FileCard.tsx`
- Create: `src/components/MediaGalleryView.tsx`
- Create: `src/components/RecentView.tsx`
- Modify: `src/components/FileBrowser.tsx`
- Create: `src/components/__tests__/FileViews.test.tsx`

**Interfaces:**
- Consumes: `useItemThumbnail` (Task 2), `ContextMenu`, `BulkActionBar`, `FileDetailsDrawer` (Task 3), store sort/selection/batch/emptyTrash actions (Task 1).
- Produces:
  - `FileCard`: clean grid card with real thumbnail preview (`aspect-[16/10]`), selection checkbox, star indicator, single `⋯` overflow menu trigger (`min-w-[44px] min-h-[44px]` on mobile), right-click handler (`onContextMenu`), zero cluttered 5-icon footer bar.
  - `MediaGalleryView`: date-grouped visual gallery for `image/*` & `video/*` with spring `All / Photos / Videos` filter pills, real thumbnails, video play overlay & size pill, click-to-lightbox, and right-click/`⋯` context menu.
  - `RecentView`: `updatedAt`-descending view grouped into `Today / This Week / Earlier` buckets with real thumbnails, quick preview, and context menu.
  - Updated `FileBrowser`: sortable desktop table header (`Ad`, `Tür`, `Boyut`, `Tarih`), sort dropdown visible on both desktop and mobile, Grid/List toggle visible on mobile too, Trash honest banner + confirmed `Çöpü Boşalt` button (with locked-Vault notice if `skippedLockedVaultCount > 0` or hidden locked Vault items exist), multi-select keyboard support (`Ctrl+A`, `Esc`, `Shift+Click`, `Ctrl+Click`), single expandable mobile `+` FAB (removing duplicate mobile Upload button), and batch Move modal support.

- [ ] **Step 1: Write the failing view tests in `src/components/__tests__/FileViews.test.tsx`**

Write tests covering:
- `test_file_browser_clean_card_and_sort_toggle`: grid card has overflow `⋯` trigger (not 5 inline action buttons); changing sort order reorders displayed items.
- `test_trash_banner_honest_copy_and_empty_trash`: Trash section renders honest retention copy (never "30 gün içinde kalıcı silinir") and clicking "Çöpü Boşalt" + confirm removes non-Vault trashed items.
- `test_media_gallery_filters_photos_and_videos`: `MediaGalleryView` renders image & video items and hides `.txt` files; toggling `Fotoğraflar` / `Videolar` filters accordingly.
- `test_recent_view_groups_by_recency`: `RecentView` renders recent non-Vault files sorted by `updatedAt` desc under date group headings.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/FileViews.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `FileCard.tsx`, `MediaGalleryView.tsx`, `RecentView.tsx`, and refactor `FileBrowser.tsx`**

- Extract `FileCard.tsx` with `useItemThumbnail`, spring hover lift, clean metadata footer, `44×44px` mobile touch target for `⋯`, and selection checkbox.
- Implement `MediaGalleryView.tsx` and `RecentView.tsx` sharing `ContextMenu` and `MediaPreviewModal`.
- Refactor `FileBrowser.tsx` to use `FileCard`, add sortable List table, sort controls + mobile Grid/List toggle, Trash honest info banner + confirmed `emptyTrash`, keyboard multi-select (`Ctrl+A`, `Esc`), unified expandable mobile `+` FAB (`Upload` + `New Folder`), and wire `BulkActionBar` + `FileDetailsDrawer`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/components/__tests__/FileViews.test.tsx src/components/__tests__/App.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/FileCard.tsx src/components/MediaGalleryView.tsx src/components/RecentView.tsx src/components/FileBrowser.tsx src/components/__tests__/FileViews.test.tsx
git commit -m "feat(ui): clean thumbnail cards, sortable list, Media Gallery, Recent view, and unified mobile FAB"
```

---

### Task 5: Sidebar Expansion, Storage Breakdown Widget, Web Virtual Drive Bridge & `Ctrl+K` Command Palette

**Files:**
- Create: `src/components/StorageBreakdownWidget.tsx`
- Create: `src/components/WebVirtualDriveBridge.tsx`
- Create: `src/components/CommandPalette.tsx`
- Modify: `src/components/DriveLayout.tsx`
- Create: `src/components/__tests__/NavigationAndPalette.test.tsx`

**Interfaces:**
- Consumes: `MediaGalleryView`, `RecentView`, `FileBrowser`, `VirtualDrivePanel`, `FileDetailsDrawer`, `MediaPreviewModal`, `TransferDrawer`, `SettingsModal`, `fetchDaemonStatus`, `isTauriDesktop`.
- Produces:
  - `StorageBreakdownWidget`: computes category totals (`photos`, `videos`, `docs`, `audio`, `other`) from `index.items` (non-trashed), renders animated segmented color bar + total uploaded size + `∞` Unlimited badge + interactive legend.
  - `WebVirtualDriveBridge({ isLocalOrigin, onRetryLocal }: Props)`: sleek visual bridge card explaining `TeleCloud (T:)` in 3 crisp steps, GitHub Releases download CTA (`https://github.com/MeTheHan/telecloud/releases`), and ONLY when `isLocalOrigin` is true shows the local daemon retry button.
  - `CommandPalette({ onOpenSettings, onTriggerUpload, onTriggerNewFolder }: Props)`: global `Ctrl+K`/`⌘K` spotlight modal with type filter pills (`All`, `Photos`, `Videos`, `Docs`, `Folders`), live search over files/folders/actions, keyboard `↑`/`↓`/`Enter`/`Esc`.
  - Updated `DriveLayout`: grouped 7-module desktop sidebar (`files`, `recent`, `media`, `starred` | `vault`, `trash`, `vdrive`), `StorageBreakdownWidget` in footer, clean `localhost`/`Tauri`-only daemon probe (zero console errors on public HTTPS web), top bar `⌘K` search trigger, mobile 5-item floating bottom bar (`files`, `media`, `recent`, `vault`, `More` bottom sheet with `starred`, `trash`, `vdrive`, `settings`, `StorageBreakdownWidget`).

- [ ] **Step 1: Write the failing navigation & palette tests in `src/components/__tests__/NavigationAndPalette.test.tsx`**

Write tests covering:
- `test_sidebar_shows_all_modules_and_storage_breakdown`: desktop sidebar renders My Files, Recent, Media Gallery, Starred, Vault, Trash, Virtual Drive (`T:`) and Storage Breakdown totals.
- `test_command_palette_opens_on_ctrl_k_and_filters`: pressing `Ctrl+K` opens `CommandPalette`, typing filters matching files & actions, pressing `Escape` closes it.
- `test_https_web_skips_localhost_daemon_probe_and_shows_web_bridge`: mocking `window.location.hostname` to `'telecloud-sigma.vercel.app'` (non-local, non-Tauri), mounting `DriveLayout` does NOT call `fetch('http://127.0.0.1:47821/...')`, and clicking `Sanal Disk (T:)` renders `WebVirtualDriveBridge` with GitHub Releases link and NO local retry button.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/NavigationAndPalette.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `StorageBreakdownWidget.tsx`, `WebVirtualDriveBridge.tsx`, `CommandPalette.tsx`, and update `DriveLayout.tsx`**

- Build the 3 focused components with Telegram spring animations and clean dark/light theming.
- Update `DriveLayout.tsx` to route `recent` → `RecentView`, `media` → `MediaGalleryView`, `vdrive` → `hasDesktopDrive ? <VirtualDrivePanel /> : <WebVirtualDriveBridge ... />`, mount `CommandPalette` + `FileDetailsDrawer`, guard `fetchDaemonStatus()` behind `isLocalOrTauri()`, and implement mobile 5-tab bar + "More" bottom sheet.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/components/__tests__/NavigationAndPalette.test.tsx src/components/__tests__/App.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/StorageBreakdownWidget.tsx src/components/WebVirtualDriveBridge.tsx src/components/CommandPalette.tsx src/components/DriveLayout.tsx src/components/__tests__/NavigationAndPalette.test.tsx
git commit -m "feat(nav): add 7-module sidebar, Storage Breakdown, Web Virtual Drive bridge, and Ctrl+K palette"
```

---

### Task 6: Login Screen Redesign & Settings API Security Fix

**Files:**
- Modify: `src/components/AuthScreen.tsx`
- Modify: `src/components/SettingsModal.tsx`
- Create: `src/components/__tests__/AuthAndSettings.test.tsx`

**Interfaces:**
- Consumes: `getCustomApiCredentialsOnly`, `getConfiguredApiCredentials`, `saveCustomApiCredentials` from `src/store/useDriveStore.ts`; `COUNTRY_DIAL_CODES` from `src/lib/phone.ts`.
- Produces:
  - Redesigned `AuthScreen`: Telegram primary gradient on `"Doğrulama Kodu Gönder"`, secondary glass pill for `"Demo Moduyla Hemen Dene"`, custom searchable country dropdown matching input aesthetics, crisp 1-line phone helper hint, specular top rim light & focus glow.
  - Hardened `SettingsModal`: reads `getCustomApiCredentialsOnly()` for input initial state (never prefills built-in env `VITE_TELEGRAM_API_ID`/`HASH`), displays green `"Yerleşik TeleCloud API aktif"` badge when built-in env credentials exist and no custom override is saved, and provides a clear Reset button when custom credentials are saved.

- [ ] **Step 1: Write the failing tests in `src/components/__tests__/AuthAndSettings.test.tsx`**

Write tests covering:
- `test_settings_never_exposes_builtin_api_credentials`: when only built-in env credentials exist (`localStorage` empty), opening `SettingsModal` renders empty API ID and API Hash inputs (values `""`) and displays the built-in active badge.
- `test_auth_screen_custom_country_picker_and_primary_cta`: renders `AuthScreen`, verifies primary `"Doğrulama Kodu Gönder"` button exists, opens custom country picker, searches `"United States"`, selects `+1`, and verifies selected dial code updates to `+1`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/__tests__/AuthAndSettings.test.tsx`
Expected: FAIL

- [ ] **Step 3: Redesign `AuthScreen.tsx` and harden `SettingsModal.tsx`**

- Update `AuthScreen.tsx`: swap CTA hierarchy, replace native `<select>` with custom searchable spring dropdown (`role="listbox"`), tighten helper copy to 1 crisp line, refine glass card specular border & focus ring.
- Update `SettingsModal.tsx`: use `getCustomApiCredentialsOnly()` for `apiId`/`apiHash` initial state, mask `apiHash` input (`type="password"` with reveal toggle), show built-in API active indicator when default env creds are present, add Reset Custom Credentials button, ensure smooth spring transitions.

- [ ] **Step 4: Run full test suite & production build**

Run: `npm test` and `npm run build`
Expected: All test suites PASS (0 failures), `tsc -b && vite build` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/AuthScreen.tsx src/components/SettingsModal.tsx src/components/__tests__/AuthAndSettings.test.tsx
git commit -m "feat(auth,settings): elevate login UX hierarchy and prevent built-in API credential exposure"
```
