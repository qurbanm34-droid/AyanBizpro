# IPKbizpro — Israr Business ERP & POS (PWA)

Multi-business shop accounting & ERP Progressive Web App built with React, Vite, Tailwind CSS, Express, Firebase, and IndexedDB offline-first sync.

## Features
- **Core ERP:** Dashboard, POS Billing & Returns, Stock / Inventory (A4 4×–9× Barcode Stickers), Purchases & Suppliers, Khata / Ledger, Cash & Bank, Expenses, Daily Roznamcha, Reports & Analytics, Diary & Reminders, AI Assistant, Recycle Bin, Settings.
- **Offline-First & Multi-Device Sync:** IndexedDB local backup vault, queued offline edits with PWA Background Sync (`public/sync-sw.js`), LAN sync packet export/import, and pull-merge-push server sync.
- **Custom Login Hierarchy:** Developer (Super Admin) approves businesses → Business Admin connects staff users (`Manager`, `Salesperson`, `Stock Manager`, `Accountant`). Passwords use salted `scrypt` hashing on the server.
- **Universal `.json` Backup Importer:** Mobile-friendly file upload + paste fallback + preview with **Merge / Replace**.
- **Languages & Accessibility:** English (`en`) & Urdu (`ur` RTL), Light/Dark themes, global button/font scaling, PIN App Lock, Encrypted Escrow Vault.

## Quick Start (Local / VPS)

```bash
npm install
cp .env.example .env
npm run build
npm start        # Node 22+ native TS support
# OR on Node 18/20:
npm run start:tsx
```

Development mode:
```bash
npm run dev
```

Type-check & build:
```bash
npm run lint
npm run build
```

## Environment Variables (`.env`)
- `GEMINI_API_KEY` — Required for the built-in AI Assistant & photo/PDF parsing routes (`/api/ai/*`).
- `APP_URL` — Public HTTPS URL where this app is hosted.
- `SESSION_SECRET` — Long random string so username/password login sessions remain valid across server restarts.
- `DEV_ADMIN_USERNAME` / `DEV_ADMIN_PASSWORD` — Optional Developer (Super Admin) credentials. If omitted, claim the Developer account once inside **Settings → Login, Sync & Backup**.

## Security Notes
- `data/` (local server JSON database storing hashed passwords and synced business data) is excluded via `.gitignore`. **Back up `data/ipkbizpro-server.json` separately on your server.**
- Never commit `.env` files to GitHub.

## Packaging as Android `.apk` or Windows `.exe` (With Own Data Folder)
This repo includes starter configs for both native wrappers:
- **Windows `.exe` (`electron/main.cjs`, `electron/preload.cjs`):** Saves data automatically inside `<exe-folder>/IPKbizpro-Data/IPKbizpro_LiveData.json` (portable mode, falling back to `%APPDATA%/IPKbizpro/IPKbizpro-Data` if the install folder is read-only).
- **Android `.apk` (`capacitor.config.json`):** Configured for `Documents/IPKbizpro/IPKbizpro_LiveData.json` (Android Scoped Storage compliant).
- **PC ↔ Mobile Sync Over Internet:** Both `.exe` and `.apk` sync with the same deployed server (`/api/sync/pull` + `/api/sync/push`) using pull-merge-push and automatically mirror the merged data back into their local folder.

1. **Download `.exe` & `.apk` Directly from GitHub Actions:**
   - Push this repo to GitHub (`main` or `master`).
   - Open the **Actions** tab on GitHub.
   - Wait for **Build Windows EXE (IPKbizpro)** and **Build Android APK (IPKbizpro)** to turn green.
   - Download **`IPKbizpro-Windows-EXE`** (`IPKbizpro-Portable.exe` & `IPKbizpro-Setup.exe`) and **`IPKbizpro-Android-APK`** (`app-debug.apk`).
2. **Developer ID (Allow / Deny Businesses & Users):**
   - Open **Settings → Login, Sync & Backup** → **First-Run Developer Setup** (or set `DEV_ADMIN_USERNAME` / `DEV_ADMIN_PASSWORD` in server secrets).
   - Approve/Suspend businesses and click **Users** on any business row to directly **Allow / Deny** individual Admin or Staff accounts.
3. **Optional Live Server URL for Packaging:**
   - Set `IPK_APP_URL` in the `.exe` environment if you want it to load a deployed HTTPS server directly for online multi-device sync and AI routes.
