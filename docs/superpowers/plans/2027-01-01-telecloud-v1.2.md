# TeleCloud v1.2.0 — Complete Cloud OS Implementation Plan

**Spec:** `C:\Users\Asus\.gemini\antigravity\brain\c4f66748-438b-42c4-989c-4abe0022a75d\telecloud-v1.2-design.md`

**Tasks:**
1. Core pure libraries + store/crypto/i18n extensions: `zipBuilder.ts`, `syntaxHighlight.ts`, `duplicates.ts`, `sharePackage.ts`, `DriveItem.tags`/`sha256` + Vault encrypted metadata support, store actions (`setItemTags`, `saveTextFile`, `downloadItemsAsZip`, `exportEncryptedSharePackage`, `importEncryptedSharePackage`).
2. UI modals & integrations: `NoteEditorModal.tsx`, `DuplicatesModal.tsx`, `SharePackageModal.tsx`, syntax-highlighted Lightbox + Edit button + streaming video URL, tag badges/filters, ZIP download in `ContextMenu`/`BulkActionBar`, quick triggers in `FileBrowser`/`DriveLayout`/`CommandPalette`.
3. Unified Desktop Single Sign-On & Video Streaming: `DaemonBridgeTransport` (`src/lib/telegram/daemonTransport.ts`), daemon `/_telecloud/bridge/*`, `/_telecloud/auth/session` (v1.1 migration), `/_telecloud/auth/qr/*`, `/_telecloud/stream/:itemId` (cache-backed RFC 7233 `206` Range), and `useDriveStore` automatic desktop binding.
4. Auto-Sync Watch Folder: `desktop/daemon/watchSync.ts` (persistent `watch-state.json`, recursive `fs.watch`, 1500ms debounce, backup-only), `/_telecloud/watch` Control API, and `VirtualDrivePanel` Watch Folders UI card.
5. Native Windows In-App Updater + `TELECLOUD_DEMO=0` + 3-Platform Release: `install_desktop_update` Tauri command with strict GitHub URL allowlist, OS-aware `updateChecker.ts`, cross-platform sidecar packaging, and 3-OS `.github/workflows/release.yml` (Windows + macOS Apple Silicon + Linux).
6. Version bump `1.2.0`, full `Vitest` + `cargo test`, `TeleCloud_1.2.0_x64-setup.exe` build, real E2E verification, merge to `main`, and GitHub Release `v1.2.0`.
