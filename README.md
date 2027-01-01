<div align="center">

<img src="public/pwa-192x192.png" alt="TeleCloud Logo" width="96" style="border-radius: 22px;" />

# TeleCloud

### Unlimited, private, zero-server cloud storage & virtual `T:` drive powered by your own Telegram account

**Web + Mobile PWA** · **Windows / macOS / Linux Virtual `T:` Drive** · **Client-Side AES-256-GCM Vault** · **\$0 Backend Cost**

[![Live App](https://img.shields.io/badge/Live_App-telecloud--sigma.vercel.app-0ea5e9?style=for-the-badge&logo=vercel)](https://telecloud-sigma.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1?style=for-the-badge)](LICENSE)

</div>

---

## Why TeleCloud?

Most Telegram-backed storage tools require every user to manually register API keys on `my.telegram.org`, install desktop-only binaries, or lack a real OS drive. **TeleCloud** is built for everyday people:

- **Zero server cost & full privacy:** 100% client-side. Your browser or desktop app connects directly to Telegram via MTProto. Files, sessions, and Vault passwords never touch any third-party server.
- **Zero technical setup for users:** Sign in with your phone number (international country-code picker) or QR code — just like Telegram Web. On first login, TeleCloud automatically creates a private `TeleCloud Drive` channel on your account.
- **Web + Mobile PWA:** Telegram-inspired spring animations (Framer Motion), glassmorphism, dark/light mode, Turkish & English support, iOS/Android "Add to Home Screen", and offline read-only cache.
- **Real Virtual `T:` Drive on Desktop (Phase 2):** Mount your Telegram cloud directly in Windows File Explorer (`TeleCloud (T:)`) with zero kernel drivers (`WinFsp` not required), smart LRU SSD caching (512 MB – 5 GB cap), HTTP `Range` streaming, OS junk filtering (`Thumbs.db`, `desktop.ini`, `.DS_Store`, `~$*`), and safe soft-delete into TeleCloud Trash.
- **Encrypted Vault (`TCV1`):** Optional single-password client-side encryption (PBKDF2-SHA256 310k iterations + framed 4 MB AES-256-GCM) encrypting file contents, filenames, and folder names. Vault cache files stay `TCV1`-encrypted even on your local SSD.
- **Large files (>2 GB):** Automatically splits uploads above 1.9 GB into seamless sequential chunks and reassembles them on download.

---

## Quick Start

### 1. Try Online (Web / Mobile PWA)
Open **[telecloud-sigma.vercel.app](https://telecloud-sigma.vercel.app)** on your phone or PC:
- Sign in with your Telegram phone number or QR code, **or** click **Demo Mode** to explore immediately without connecting Telegram.
- **iOS:** Safari → Share → *Add to Home Screen*.
- **Android:** Chrome → *Install App*.

### 2. Run Locally

```bash
git clone https://github.com/MeTheHan/telecloud.git
cd telecloud
npm install
```

Copy `.env.example` to `.env.local` and add your one-time Telegram API credentials from [my.telegram.org](https://my.telegram.org):

```env
VITE_TELEGRAM_API_ID=your_api_id
VITE_TELEGRAM_API_HASH=your_api_hash
```

Start the Web/PWA dev server:

```bash
npm run dev
```

### 3. Mount Virtual `TeleCloud (T:)` Drive on Desktop

Start the local loopback-only (`127.0.0.1:47821`) WebDAV + LRU SSD Cache daemon:

```bash
npm run drive:daemon
```

Then open TeleCloud → **Virtual Drive (`T:`)** in the sidebar:
1. Connect your Telegram account once (session persists locally in `%LOCALAPPDATA%\TeleCloud\session.txt`).
2. Click **Mount `T:` Drive** — **`TeleCloud (T:)`** appears immediately in Windows File Explorer!

To launch the native **Tauri 2** desktop app with system tray:

```bash
npm run tauri:dev
```

---

## Architecture

```mermaid
flowchart LR
    PWA["Web / Mobile PWA\n(React 19 + Framer Motion + IndexedDB)"] --> Core["Shared Protocol Core\n(TeleCloud Index v1 + TCV1 AES-256-GCM)"]
    Explorer["Windows Explorer / Finder\n(TeleCloud T: Drive)"] --> Daemon["Loopback WebDAV + LRU SSD Cache\n(127.0.0.1:47821)"]
    Daemon --> Core
    Core --> TG["User's Private Telegram Channel\n(TeleCloud Drive)"]
```

- **Protocol:** `TeleCloud Index v1` (pinned `telecloud-index.json` with 30-day deletion tombstones + caption-based channel recovery) shared identically between Web PWA and Desktop Virtual Drive.
- **Vault Format:** `TCV1` framed AES-256-GCM container (`4 MB` frames with per-frame SHA-256 derived 12-byte nonces).

---

## Testing & Verification

```bash
npm test        # 17 test suites, 50 unit & integration tests (Crypto, Index, Queue, WebDAV, Mount, UI)
npm run build   # TypeScript + Vite + PWA Service Worker build
cd src-tauri && cargo check
```

---

## Disclaimer

TeleCloud is an independent open-source project and is not affiliated with Telegram FZ-LLC. Storage is subject to Telegram's service terms, account status, and rate limits (`FLOOD_WAIT`). Always keep an independent backup of irreplaceable data.

## License

MIT © [MeTheHan](https://github.com/MeTheHan)
