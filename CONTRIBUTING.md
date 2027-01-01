# Contributing to TeleCloud

Thank you for your interest in improving **TeleCloud**! Every contribution — bug fixes, UI polish, documentation, translations, or desktop virtual drive improvements — is welcome.

## Development Setup

### Prerequisites
- **Node.js** 22+ (tested on Node 24) and **npm**
- **Rust** toolchain (`rustup`) — only required if working on `src-tauri/`
- Optional: Your own Telegram `api_id` and `api_hash` from [my.telegram.org](https://my.telegram.org) in `.env.local` (Demo Mode works out of the box without Telegram credentials)

### Install & Run

```bash
git clone https://github.com/MeTheHan/telecloud.git
cd telecloud
npm install
cp .env.example .env.local
npm run dev
```

To run the local Windows/macOS/Linux Virtual Drive (`T:`) daemon:

```bash
npm run drive:daemon
```

To run the Tauri 2 desktop app with system tray:

```bash
npm run tauri:dev
```

## Verification Checklist

Before opening a Pull Request, please make sure every check passes:

```bash
npm test              # Runs all Vitest unit & integration test suites
npm run build         # Verifies TypeScript (tsc -b) + Vite + PWA Service Worker build
cd src-tauri && cargo check   # Required if modifying Rust / Tauri files
```

## Project Structure

- `src/lib/` — Shared protocol core (`indexSync.ts`, `crypto.ts`, `transferQueue.ts`, `phone.ts`, `i18n.ts`, `telegram/`)
- `src/store/` — Zustand state orchestration (`useDriveStore.ts`)
- `src/components/` — Animated React 19 + Framer Motion + Tailwind CSS v4 UI
- `desktop/daemon/` — Loopback WebDAV server, smart LRU SSD cache (`diskCache.ts`), OS mount manager, and Control API
- `src-tauri/` — Tauri 2 native desktop shell and system tray

## Pull Request Guidelines

1. Write failing tests first (TDD) for bug fixes and new features.
2. Keep the primary UI free of technical jargon (`MTProto`, `api_hash`, `StringSession`, `messageId`) and update both `tr` and `en` keys in `src/lib/i18n.ts`.
3. Never commit `.env.local`, real phone numbers, session tokens, or API secrets.
4. Keep commits focused and descriptive (Conventional Commits style: `feat:`, `fix:`, `docs:`, `chore:`).
