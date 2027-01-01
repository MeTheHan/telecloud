# TeleCloud v1.1.0 — Implementation Plan

**Goal:** Deliver TeleCloud v1.1.0 with In-App GitHub Release Update Notifications, Windows Autostart & Auto-Mount `T:`, Drag-and-Drop to Folders, Recursive Folder Upload (preserving nested hierarchy), Keyboard Navigation + enhanced `Ctrl+K` quick actions, and GitHub Actions CI + Automated Release pipelines.

**Tasks:**
1. **In-App Update Checker (`src/lib/updateChecker.ts` + `DriveLayout.tsx` + `src-tauri/tauri.conf.json` CSP):** Semver comparison (`isNewerVersion`), GitHub Releases latest API fetch, per-version dismiss in `localStorage`, sleek dismissible update pill banner.
2. **Windows Autostart & Auto-Mount `T:` (`desktop/daemon/autostart.ts` + `desktop/daemon/server.ts` + `src/lib/daemonClient.ts` + `VirtualDrivePanel.tsx`):** Non-admin HKCU `Run` key manager, persisted `desktop-prefs.json`, `/_telecloud/prefs` endpoint (token-protected), auto-mount on daemon startup when authenticated, UI switches in Virtual Drive panel.
3. **Drag-and-Drop to Folders & Recursive Folder Upload (`src/lib/folderUpload.ts` + `useDriveStore.ts` + `FileCard.tsx` + `FileBrowser.tsx`):** Internal drag (`application/x-telecloud-item`) onto folder cards/rows (supporting multi-select drag), recursive `webkitGetAsEntry()` + `webkitdirectory` folder upload reconstructing nested folders inside normal drive or Vault.
4. **Keyboard Navigation & `Ctrl+K` Quick Actions (`FileBrowser.tsx` + `CommandPalette.tsx` + `DriveLayout.tsx`):** Arrow-key item focus ring, `Enter` open/preview, `Delete` trash, plus `Upload Files`, `Upload Folder`, and `New Folder` commands inside `Ctrl+K`.
5. **GitHub Actions CI & Release Workflows (`.github/workflows/ci.yml` + `.github/workflows/release.yml`):** Automated test/build/Rust checks on push/PR and automated Windows NSIS `.exe` build + SHA-256 GitHub Release on `v*` tags.
6. **Version Bump (`1.1.0`), Full Test Suite, NSIS `.exe` Build, E2E Verification & GitHub Release `v1.1.0`.**
