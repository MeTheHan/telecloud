# Security Policy

## Security Architecture

TeleCloud is designed with a **zero-server, local-first** threat model:

- **No Relay or Storage Servers:** All file uploads, downloads, and index reads go directly between your device and Telegram's MTProto servers.
- **Private Telegram Channel:** On first login, TeleCloud creates a strictly private (`broadcast: true, megagroup: false`) channel named `TeleCloud Drive` with no public username. Never share the private `t.me/+...` invite link shown inside Telegram.
- **Client-Side Vault (`TCV1`):** Files and folders inside **Vault (Kasa)** are encrypted locally with PBKDF2-SHA256 (`310,000` iterations) + framed 4 MB `AES-256-GCM` before leaving your device. Filenames, folder names, and MIME types are encrypted inside `encryptedMeta`, and Telegram captions for Vault items contain no filenames. Desktop Vault cache files remain `TCV1`-encrypted on SSD at all times.
- **Loopback-Only Desktop Daemon:** The local WebDAV & Control API server binds strictly to `127.0.0.1` (never `0.0.0.0`), validates `Host` headers against DNS rebinding, and requires a per-session `X-TeleCloud-Token` header on all mutating Control API endpoints.
- **Local Session Storage:** Telegram session tokens stay strictly in your browser IndexedDB (Web/PWA) or `%LOCALAPPDATA%\TeleCloud\session.txt` with `0600` permissions (Desktop Daemon) and are cleared on sign-out.

## Supported Versions

| Version | Supported |
| --- | --- |
| `main` (v1.x) | :white_check_mark: |

## Reporting a Vulnerability

**Please do not open public GitHub issues for security vulnerabilities.**

Instead, report vulnerabilities privately via [GitHub Security Advisories](https://github.com/MeTheHan/telecloud/security/advisories/new) with:

1. A clear description of the issue and affected component (Web PWA, `TCV1` Vault crypto, Desktop WebDAV daemon, or Tauri shell).
2. Minimal reproduction steps or proof-of-concept.
3. Any suggested mitigation.

> **Reminder:** Never include Telegram `api_hash`, `StringSession` tokens, phone numbers, Vault passwords, or private channel invite links in any report or screenshot.
