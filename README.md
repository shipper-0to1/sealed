# Sealed

**A local-first encrypted vault for the letters you never send.**

Write what you cannot say out loud. Seal it. Let the weight settle — or unlock it when you are ready.

![License](https://img.shields.io/badge/license-MIT-c4a574)
![Privacy](https://img.shields.io/badge/privacy-local--first-6a9b7a)

## Why Sealed?

Most journaling apps want your data in the cloud. Sealed keeps everything on *your* device:

- **AES-GCM encryption** with PBKDF2 (250k iterations) via the Web Crypto API
- **IndexedDB** storage — no server, no account, no sync unless you choose to export
- **Emotional weight** — each letter carries a living score that decays with time or drops when you face it
- **Time locks & growth locks** — seal a letter until a future date, or until you have written enough to outgrow it
- **Mirror mode** — rewrite a letter as if *you* received it; practice empathy with yourself

## Features

| Feature | Description |
|---------|-------------|
| Drafts | Write freely, save as plaintext drafts (still local-only) |
| Seal | Encrypt body with your passphrase; clear plaintext from storage |
| Time lock | Cannot unlock until a chosen datetime |
| Growth lock | Cannot unlock until you have written N total letters |
| Weight | Estimated from length + intensity cues; decays while sealed |
| Mirror | Create a companion letter written from the recipient's chair |
| Archive / Destroy | Soft-archive or permanently delete |

## Quick start

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`).

Create a passphrase (never leaves the browser). Write a letter. Seal it.

## Build

```bash
npm run build
npm run preview
```

Static output lands in `dist/`. Deploy anywhere that serves static files (Vercel, Netlify, GitHub Pages, a USB stick).

## Security model

1. Passphrase → PBKDF2 → AES-GCM key
2. Each sealed letter has its own random salt + IV
3. A vault "seal" (encrypted constant) verifies the passphrase without storing it
4. Drafts are **not** encrypted (convenience). Seal anything sensitive.
5. There is **no recovery**. Forgot the passphrase? The sealed letters are gone. That is intentional.

## Tech

- React 19 + TypeScript
- Vite
- IndexedDB
- Web Crypto API
- date-fns, lucide-react

## License

MIT
