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

1. Deploy the app to a permanent HTTPS URL (Cloud Run, Railway, Render, or your VPS).
2. **Android `.apk` / `.aab`:**
   - **Fastest:** Paste the live HTTPS URL into [PWABuilder](https://www.pwabuilder.com/) → **Package for Stores → Android**.
   - **Native (with folder bridge):** Install `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/filesystem`, then run `npx cap sync android` and build in Android Studio.
3. **Windows `.exe` / `.msix`:**
   - **Fastest:** Use [PWABuilder](https://www.pwabuilder.com/) → **Package for Stores → Windows**.
   - **Portable `.exe` (with `IPKbizpro-Data` folder):** Install `electron` & `electron-builder` on your PC and point `"main": "electron/main.cjs"` to package the `.exe`.
