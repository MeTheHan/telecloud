<div align="center">

<img src="./assets/telecloud-header.svg" alt="TeleCloud — Unlimited Private Cloud & Virtual T: Drive" width="100%" />

<br />
<br />

<a href="https://telecloud-sigma.vercel.app">
  <img src="https://img.shields.io/badge/LAUNCH_LIVE_APP-telecloud--sigma.vercel.app-0ea5e9?style=for-the-badge&logo=vercel&logoColor=white" alt="Launch Live App" height="36" />
</a>
&nbsp;
<a href="https://github.com/MeTheHan/telecloud/releases/latest">
  <img src="https://img.shields.io/badge/DOWNLOAD_DESKTOP-TeleCloud_v1.2.0_(Win_%7C_Mac_%7C_Linux)-6366f1?style=for-the-badge&logo=windows11&logoColor=white" alt="Download TeleCloud Desktop" height="36" />
</a>

<br />
<br />

[![GitHub Stars](https://img.shields.io/github/stars/MeTheHan/telecloud?style=flat-square&logo=github&color=0ea5e9)](https://github.com/MeTheHan/telecloud/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/MeTheHan/telecloud?style=flat-square&logo=github&color=6366f1)](https://github.com/MeTheHan/telecloud/network/members)
[![License: MIT](https://img.shields.io/github/license/MeTheHan/telecloud?style=flat-square&color=10b981)](./LICENSE)
[![React 19](https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-ffc131?style=flat-square&logo=tauri&logoColor=black)](https://v2.tauri.app)
[![Tests](https://img.shields.io/badge/Vitest-100+_Passing-22c55e?style=flat-square&logo=vitest&logoColor=white)](./package.json)

<br />

**[See It In Action](#-see-it-in-action)** · **[Why TeleCloud?](#-why-telecloud)** · **[Features](#-features)** · **[Architecture](#-architecture)** · **[Quick Start](#-quick-start)** · **[Virtual `T:` Drive](#-virtual-drive-t-setup)** · **[FAQ](#-deep-dive--faq)**

<br />

<a href="https://telecloud-sigma.vercel.app">
  <img src="./assets/hero-banner.jpg" alt="TeleCloud Web PWA, Mobile PWA, and Windows TeleCloud (T:) Virtual Drive" width="100%" />
</a>

</div>

---

## 🎬 See It In Action

<div align="center">
  <img src="./assets/demo.gif" alt="TeleCloud end-to-end demo: zero-setup auth, TCV1 Vault upload, Virtual T: Drive mount, and cross-device sync" width="100%" />
</div>

Sign in with your phone number or QR code in seconds, upload encrypted or multi-GB chunked files straight to your private `TeleCloud Drive` Telegram channel, and mount **`TeleCloud (T:)`** in Windows File Explorer with a capped smart SSD cache — all at **\$0 server cost**.

---

## 💡 Why TeleCloud?

Everyday users hit painful **15 GB / 5 GB cloud paywalls** and run out of space on small laptop SSDs, while existing Telegram-based drives force non-technical people to register developer API keys on `my.telegram.org` or restrict them to desktop-only binaries. **TeleCloud** combines a zero-setup Web + Mobile PWA with a zero-driver Windows `TeleCloud (T:)` virtual drive sharing one open protocol.

| Capability | TeleCloud | Google Drive / iCloud | Typical Telegram Drives |
| :--- | :---: | :---: | :---: |
| **Total Storage Quota** | **Unlimited** *(Telegram account)* | 5 GB – 15 GB free, then paid | Unlimited *(Telegram account)* |
| **Server / Hosting Cost** | **\$0** *(100% client-side static)* | Monthly subscription | \$0 |
| **End-User `my.telegram.org` Setup** | **Not required** *(Phone / QR)* | N/A | Usually required per user |
| **iOS + Android + Desktop Web PWA** | **Yes** *(Installable, offline cache)* | Yes | Usually Desktop / Android only |
| **Real Windows `TeleCloud (T:)` Drive** | **Yes** *(No WinFsp / No Admin)* | Native app | WebDAV manual or none |
| **Client-Side Encrypted Vault (`TCV1`)** | **Yes** *(Names + files + SSD cache)* | Server-readable by default | Often beta or unencrypted metadata |
| **Files > 2 GB** | **Auto-chunked** *(1.9 GB parts)* | Supported | Varies |

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>☁️ Zero-Server Web &amp; Mobile PWA</h3>
      <ul>
        <li><strong>Instant Sign-In:</strong> International country-code picker (<code>+90</code>, <code>+1</code>, <code>+44</code>, <code>+49</code>...) + 2FA or scannable <strong>QR code</strong> login — plus 1-click <strong>Demo Mode</strong>.</li>
        <li><strong>Telegram-Grade Motion:</strong> Built with Framer Motion spring physics, shared-element gliding tabs, glassmorphism, dark/light themes, and Turkish/English localization.</li>
        <li><strong>Mobile-First PWA:</strong> Safe-area notch support, floating glass bottom dock, offline read-only IndexedDB browsing, and instant F5 cached restore with zero login flash.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>💾 Real Windows <code>TeleCloud (T:)</code> Drive</h3>
      <ul>
        <li><strong>Zero Kernel Drivers:</strong> Mounts directly in File Explorer as <code>TeleCloud (T:)</code> via loopback WebDAV (<code>127.0.0.1:47821</code>) with automatic non-admin Windows <code>WebClient</code> ETW startup.</li>
        <li><strong>Small SSD Lifesaver:</strong> Smart LRU SSD cache (512 MB – 5 GB limit) never evicts pending dirty uploads and auto-recovers after crashes.</li>
        <li><strong>Desktop SSO &amp; Auto-Sync Watch Folders:</strong> Sign in <em>once</em> to unlock both the Desktop UI and <code>T:</code> drive, and auto-backup local folders into <code>Yedekler/</code> with backup-only safety and native in-app Windows updates.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔐 Client-Side Encrypted Vault (<code>TCV1</code>)</h3>
      <ul>
        <li><strong>Zero-Knowledge Encryption:</strong> PBKDF2-SHA256 (<code>310,000</code> iterations) + framed 4 MB <code>AES-256-GCM</code> container with per-frame SHA-256 derived nonces.</li>
        <li><strong>Hidden Metadata:</strong> Filenames, folder names, and MIME types are encrypted inside <code>encryptedMeta</code>; Telegram captions for Vault items never expose names.</li>
        <li><strong>Zero-Plaintext SSD Policy:</strong> Desktop Vault files mounted at <code>T:\Kasa</code> stay <code>TCV1</code>-encrypted on disk at all times and decrypt only in memory while unlocked.</li>
        <li><strong>Encrypted Share Packages (<code>.tcv</code>):</strong> Export any file as a zero-server, passphrase-encrypted <code>TCS1</code> package that recipients decrypt locally inside TeleCloud.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Resilient Sync &amp; Media Engine</h3>
      <ul>
        <li><strong>Shared <code>TeleCloud Index v1</code>:</strong> Pinned channel index with 30-day deletion tombstones (prevents cross-device resurrection), 15s pull-merge-push sync, and channel caption rebuild recovery.</li>
        <li><strong>Rate-Limit Safe Queue:</strong> Max 3 concurrent transfers, automatic <code>&gt;1.9 GB</code> file chunking/reassembly, in-session pause/resume/cancel, and automatic <code>FLOOD_WAIT</code> backoff.</li>
        <li><strong>Built-In Note &amp; Code Editor:</strong> Split Markdown editor, safe syntax highlighting, color tags, duplicate file cleaner, batch <code>.zip</code> folder/multi-file downloads, and HTTP <code>206 Range</code> cache-backed video streaming.</li>
      </ul>
    </td>
  </tr>
</table>

---

## 🏗️ Architecture

```mermaid
flowchart TD
    subgraph ClientSurfaces["User Surfaces"]
        PWA["Web & Mobile PWA\n(React 19 · Framer Motion · IndexedDB)"]
        Explorer["Windows File Explorer / Finder\n(TeleCloud T: Virtual Drive)"]
        Tauri["Tauri 2 Desktop Shell\n(Native Window · System Tray)"]
    end

    subgraph LocalDaemon["Loopback Desktop Daemon (127.0.0.1:47821)"]
        WebDAV["RFC 4918 WebDAV Server\n(/TeleCloud · LOCK/UNLOCK · Range 206 · Junk Filter)"]
        ControlAPI["Authenticated Control API\n(/_telecloud/* · X-TeleCloud-Token · Host Guard)"]
        LRUCache["Smart LRU SSD Cache\n(512 MB–5 GB · Dirty-Safe · TCV1 Encrypted Vault)"]
    end

    subgraph SharedCore["Shared Protocol Core (src/lib/)"]
        IndexSync["TeleCloud Index v1\n(LWW Merge · 30d Tombstones · Caption Recovery)"]
        Crypto["TCV1 Vault Crypto\n(PBKDF2 310k · 4 MB AES-256-GCM Frames)"]
        Queue["Transfer Queue\n(Max 3 Concurrent · 1.9 GB Chunks · FLOOD_WAIT)"]
        MTProto["GramJS MTProto Transport\n(Browser WSS / Node Native TCP)"]
    end

    Telegram["User's Own Telegram Account\nPrivate Channel: TeleCloud Drive\n(Pinned telecloud-index.json + File Chunks)"]

    PWA --> IndexSync
    PWA --> Crypto
    PWA --> Queue
    PWA -. "Desktop Control" .-> ControlAPI
    Tauri --> PWA
    Explorer --> WebDAV
    WebDAV --> LRUCache
    ControlAPI --> LRUCache
    LRUCache --> IndexSync
    LRUCache --> Crypto
    LRUCache --> Queue
    IndexSync --> MTProto
    Queue --> MTProto
    MTProto --> Telegram
```

---

## 🚀 Quick Start

### Option 1 — Use Instantly (Zero Install)
Visit **[https://telecloud-sigma.vercel.app](https://telecloud-sigma.vercel.app)** on desktop or mobile:
- Sign in directly with your Telegram phone number or QR code — or click **Demo Mode** to explore immediately.
- **iOS (Safari):** Tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Tap the **Install** banner or browser menu → **Install App**.

### Option 2 — Local Development & Self-Hosting

```bash
git clone https://github.com/MeTheHan/telecloud.git
cd telecloud
npm install
cp .env.example .env.local
```

Add your one-time Telegram app credentials from [my.telegram.org](https://my.telegram.org) into `.env.local`:

```env
VITE_TELEGRAM_API_ID=your_api_id
VITE_TELEGRAM_API_HASH=your_api_hash
```

Start the Web + Mobile PWA dev server:

```bash
npm run dev
```

Build for static deployment (Vercel, Cloudflare Pages, Netlify, or GitHub Pages — `vercel.json` is preconfigured):

```bash
npm run build
```

---

## 💽 Virtual Drive (`T:`) Setup

Mount your Telegram cloud as a real **`TeleCloud (T:)`** drive in Windows File Explorer (also exposes a standard WebDAV URL for macOS Finder / Linux Files):

```bash
# 1. Start the local loopback-only virtual drive daemon
npm run drive:daemon

# 2. (Optional) Launch the native Tauri 2 desktop app with system tray
npm run tauri:dev
```

Then open **Virtual Drive (`T:`)** in the TeleCloud sidebar:
1. Sign in once with your Telegram phone number (your session persists locally at `%LOCALAPPDATA%\TeleCloud\session.txt`, independent from your browser session).
2. Click **Mount `T:` Drive** — TeleCloud automatically triggers Windows `WebClient` (no Admin required), mounts `http://localhost:47821/TeleCloud`, and labels it **`TeleCloud (T:)`** in File Explorer.

### Running Automated Tests

```bash
npm test                     # 17 test files, 50 unit & integration tests
cd src-tauri && cargo check  # Verify Tauri 2 Rust desktop shell
```

---

## 🔍 Deep Dive & FAQ

<details>
<summary><strong>🔐 Security &amp; TCV1 Vault Cryptography Details</strong></summary>

- **Zero backend:** No files, sessions, or credentials ever leave the client → Telegram path.
- **Key derivation:** User master password + 16-byte random salt → `PBKDF2-SHA256` (`310,000` iterations) → 256-bit `AES-GCM` master key, verified locally via an encrypted canary token stored in `telecloud-index.json`.
- **`TCV1` binary wire format:** `[4B 'TCV1'][16B fileSalt][4B frameSize (4 MB)][4B totalFrames]` followed by framed `[4B cipherLen][AES-256-GCM ciphertext]` blocks using deterministic per-frame 12-byte nonces (`SHA-256(fileSalt || uint32BE(frameIndex)).slice(0, 12)`).
- **Local daemon hardening:** Binds strictly to `127.0.0.1`, rejects non-localhost `Host` headers (DNS rebinding protection), restricts CORS to localhost/Tauri origins, and enforces a per-session `X-TeleCloud-Token` header on every mutating `/_telecloud/*` endpoint.

</details>

<details>
<summary><strong>🛠️ Local Daemon Control API &amp; WebDAV Endpoints</strong></summary>

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/TeleCloud/*` *(alias: `/dav/*`)* | `OPTIONS`, `PROPFIND`, `GET`, `HEAD`, `PUT`, `MKCOL`, `DELETE`, `MOVE`, `COPY`, `LOCK`, `UNLOCK`, `PROPPATCH` | RFC 4918 WebDAV virtual drive (`127.0.0.1:47821`) |
| `/_telecloud/status` | `GET` | Daemon auth, mount, cache, and Windows WebClient diagnostics |
| `/_telecloud/auth/phone`, `/code`, `/password`, `/logout` | `POST` | Live Telegram authentication & session persistence (`X-TeleCloud-Token` required) |
| `/_telecloud/mount`, `/unmount` | `POST` | Mount or cleanly unmount Windows drive letter (`T:` default) |
| `/_telecloud/cache/limit`, `/cache/clear` | `POST` | Adjust LRU SSD cap or clear clean cache entries (dirty files protected) |
| `/_telecloud/vault/mount` | `POST` | Mount/unmount encrypted `T:\Kasa` virtual folder |
| `/_telecloud/watch` | `POST` | Add, toggle, or remove backup-only Auto-Sync Watch Folders |
| `/_telecloud/bridge/*` | `GET`, `POST` | Unified Desktop SSO Telegram bridge (shared index, upload, download, delete) |
| `/_telecloud/stream/:itemId` | `GET` | Cache-backed RFC 7233 HTTP `206 Partial Content` video streaming (non-Vault) |
| `/_telecloud/sync` | `POST` | Trigger immediate pull-merge-push sync with Telegram |

</details>

<details>
<summary><strong>❓ Frequently Asked Questions (FAQ)</strong></summary>

**Is my `TeleCloud Drive` Telegram channel really private if I see a `t.me/+...` link?**
Yes. Telegram creates a strictly private channel (`broadcast: true, megagroup: false`, no public username) and generates an unsearchable `t.me/+...` invite token visible only to you. Nobody can find or join it unless you share that link.

**Why does Windows File Explorer show my `C:` drive free space under `TeleCloud (T:)`?**
Windows' built-in WebDAV redirector (`WebClient`) ignores WebDAV `quota-available-bytes` and always mirrors the free space of `C:` in Explorer. Your files still upload to Telegram (no total GB/TB quota), and your local SSD stays capped by the Smart SSD Cache setting.

**Why does Windows block downloading files over 50 MB from `T:` by default?**
Windows sets `WebClient\Parameters\FileSizeLimitInBytes` to 50 MB by default. TeleCloud detects this automatically in the **Virtual Drive (`T:`)** panel and provides a 1-click copyable Administrator PowerShell command to raise it to `4 GB` (`0xffffffff`).

**Can I run games or databases directly from `T:`?**
No. TeleCloud is designed for documents, photos, videos, archives, and everyday files — not high-IOPS games or live database engines. Always keep an independent backup of irreplaceable data.

</details>

---

## 📈 Star History

<div align="center">
  <a href="https://star-history.com/#MeTheHan/telecloud&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=MeTheHan/telecloud&type=Date&theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=MeTheHan/telecloud&type=Date" />
      <img alt="TeleCloud Star History Chart" src="https://api.star-history.com/svg?repos=MeTheHan/telecloud&type=Date&theme=dark" width="100%" />
    </picture>
  </a>

  <br />
  <br />

  **If TeleCloud helped free up your SSD or cloud storage, consider giving it a ⭐ on GitHub!**

  Released under the [MIT License](./LICENSE) · Built by [MeTheHan](https://github.com/MeTheHan)

  <sub>TeleCloud is an independent open-source project and is not affiliated with Telegram FZ-LLC.</sub>
</div>
