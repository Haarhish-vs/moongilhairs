# Moongil Hair Enterprises – Orders

Mobile-first (iPhone-optimised) PWA for managing clients, orders and invoices.
Built with Next.js (App Router, JavaScript), Tailwind CSS v4, Dexie (IndexedDB), jsPDF and Lucide icons.

> Status: project setup only. Client, order and invoice features are not implemented yet.

## Setup

Requires Node.js 20+.

```bash
npm install
npm run dev      # http://localhost:3000
```

Other scripts:

```bash
npm run build    # production build
npm start        # serve the production build
npm test         # node --test tests/
```

## Install on iPhone

Open the deployed (HTTPS) site in Safari → Share → **Add to Home Screen**.
The service worker (`public/sw.js`) is registered in production builds only.

## Structure

- `src/app` – routes (dashboard, clients, orders, invoices, settings)
- `src/components` – layout (AppShell, Header, BottomNavigation) and feature components
- `src/lib` – database, prices, calculations, invoice/WhatsApp helpers
- `src/hooks` – data hooks
- `public` – `logo.png`, `manifest.json`, `sw.js`, `icons/`
- `tests` – unit tests

The `@/` alias points to `src/` (see `jsconfig.json`).

## Theme

Deep gold `#A87918`, rich gold `#C49A35`, champagne `#E8D8AD`, ivory `#FFFDF6`, cream `#F7F2E7`, dark brown text `#302313`.
Fonts: Cormorant Garamond (headings) and Inter (body) via `next/font/google`.
Tailwind tokens: `gold-deep`, `gold`, `champagne`, `ivory`, `cream`, `ink`.

## Environment & admin authentication

```bash
npm run setup:env        # creates .env.local (never overwrites existing values) + generates ADMIN_SESSION_SECRET
npm run admin:password   # prompts (hidden) for the admin password, stores only the bcrypt hash
npm run verify:auth      # checks Supabase connectivity, bcrypt, sessions, rate limiting, logout
```

- `.env.local` is git-ignored; `.env.example` holds empty placeholders only.
- Sessions are signed JWTs (`jose`) in an HTTP-only, SameSite=Lax cookie (Secure in production). All routes except `/login` are protected by `src/proxy.js`.
- Use `getAdminSupabase()` (`src/lib/supabase/server.js`) for database writes; it refuses to run without a valid admin session. Only the publishable key is used, so Supabase RLS always applies.
- Login is rate limited to 5 failures per 15 minutes per IP and per e-mail (in memory; use a shared store if you deploy to multiple instances).

## Deploying to Vercel

Add these in **Vercel → Project → Settings → Environment Variables** (Production), then **redeploy**:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | your Supabase project URL |
| `SUPABASE_SECRET_KEY` | the Supabase secret key (`sb_secret_…`) — server only, never `NEXT_PUBLIC_` |
| `ADMIN_EMAIL` | the admin login e-mail |
| `ADMIN_PASSWORD_HASH` | the bcrypt hash from `.env.local` (`$2b$12$…`). Backslashes before `$` are removed automatically if you copy them by mistake |
| `ADMIN_SESSION_SECRET` | 32+ random characters (the value in `.env.local` works) |
| `NEXT_PUBLIC_SITE_NAME`, `NEXT_PUBLIC_SITE_URL` | `Moongil Hair Enterprises` and your live URL |
| `NEXT_PUBLIC_WHATSAPP_NUMBER`, `INVOICE_CURRENCY` | `917871428829`-style number, `USD` |

If sign-in shows **"Server is not configured. Check these environment variables: …"**, the named variables are missing or invalid.
Changing a variable only takes effect after a new deployment.
