# CAMPUS Deployment Guide (Single Vercel Project + Neon PostgreSQL)

This guide explains how to deploy **CAMPUS** (React/Vite frontend + Express/Socket.IO backend) through **one Vercel project** on a single domain, using **Neon PostgreSQL** for both application data and binary file storage (`BYTEA`).

---

## Architecture Overview

- **Single Vercel Project (`vercel.json`)**:
  - Builds the React + Vite frontend into `client/dist`.
  - Routes `/api/*` and `/socket.io/*` to `api/index.js` (Vercel Serverless / Fluid Compute Function wrapping `server/src/app.js` and Socket.IO).
  - Rewrites all other paths (`/(.*)`) to `/index.html` for React Router SPA navigation.
- **Neon PostgreSQL (`server/migrations/001`–`004`)**:
  - Stores all relational data AND binary uploaded files (`stored_files.file_data BYTEA`) — no Cloudflare R2 or S3 bucket required.
  - Uses pooled `DATABASE_URL` (`-pooler`) for runtime queries (`max: 3` connections per serverless instance when `VERCEL` is set) and unpooled `DATABASE_URL_UNPOOLED` for migrations.

### Important Platform Limits & Real-Time Notes
1. **File Upload Size Limit (4 MB default)**:
   Vercel Functions enforce a **4.5 MB** request/response body payload limit. `MAX_IMAGE_SIZE_MB` and `MAX_FILE_SIZE_MB` default to `4` MB so uploads and downloads pass cleanly through `api/index.js`.
   Also note Neon Free Plan storage limits (typically 0.5 GB total database size); storing many large binary files in `BYTEA` consumes database storage faster than external object storage.
2. **Socket.IO on Vercel**:
   - Standard Vercel Serverless HTTP functions do not retain long-lived stateful WebSocket connections across multiple horizontal instances.
   - To run WebSockets reliably on Vercel, enable **Fluid Compute** in your Vercel Project Settings (Settings → Functions → Fluid Compute). Even with Fluid Compute, each WebSocket is pinned to a single function instance and has a max execution duration (`maxDuration: 60` in `vercel.json` or higher on Pro).
   - For multi-instance scaling where users connect to different serverless instances simultaneously, attach `@socket.io/redis-adapter` backed by Upstash Redis in `server/src/realtime/socketServer.js`.
   - Core chat messages, notifications, and presence also persist in PostgreSQL so REST endpoints remain reliable if a socket reconnects.

---

## 1. Configure Neon PostgreSQL

1. Sign in at [https://console.neon.tech](https://console.neon.tech) and open or create your project (`silent-firefly-43539338`, branch `production`).
2. Copy **two** connection strings from **Connect**:
   - **Pooled connection string** (hostname contains `-pooler`) → use for `DATABASE_URL`.
   - **Direct / Unpooled connection string** (no `-pooler`) → use for `DATABASE_URL_UNPOOLED`.
3. Ensure `?sslmode=require` is included in both URLs and set `DB_SSL=true`.

---

## 2. Run Database Migrations

From the project root (`CAMPUS 1`), with `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set in `.env`:

```bash
npm --prefix server install
npm run migrate
```

Verify that migrations `001_initial_schema.sql` through `004_pg_file_storage.sql` all report `Applied migration`.

---

## 3. Prepare Environment Variables

Review `.env.example` in the project root. Never commit `.env` or real secrets to GitHub.

Generate strong 64-character hex secrets for JWT & AES encryption:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Run that 3 times to generate unique values for:
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `API_KEY_ENCRYPTION_SECRET`

---

## 4. Push the Project to GitHub

1. Initialize Git (if not already initialized) and verify `.env` is ignored by `.gitignore`:
   ```bash
   git status
   ```
   Confirm `.env`, `.env.local`, `.neon`, and `node_modules/` are **not** staged.
2. Commit and push to a new or existing GitHub repository:
   ```bash
   git add .
   git commit -m "Configure CAMPUS for single-project Vercel deployment with Neon BYTEA storage"
   git push -u origin main
   ```

---

## 5. Import Repository into ONE Vercel Project

1. Go to [https://vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Select **Framework Preset**: `Other` (or leave Vercel to read `vercel.json`).
3. Keep **Root Directory** as `./` (the repository root containing `vercel.json`, `api/`, `client/`, and `server/`).

---

## 6. Vercel Project Settings

Verify these Build & Development Settings (pre-configured in `vercel.json`):
- **Install Command**: `npm install && npm --prefix client install && npm --prefix server install`
- **Build Command**: `npm run build`
- **Output Directory**: `client/dist`
- **Node.js Version**: `20.x` or `22.x`
- **Fluid Compute** (recommended for Socket.IO WebSockets): Enable under **Project Settings → Functions → Fluid Compute**.

---

## 7. Add Environment Variables in Vercel

In **Project Settings → Environment Variables** (select Production, Preview, and Development):

| Variable | Example / Value | Required |
|---|---|---|
| `NODE_ENV` | `production` | Yes |
| `APP_URL` | `https://your-project.vercel.app` | Yes |
| `CLIENT_URL` | `https://your-project.vercel.app` | Yes |
| `DATABASE_URL` | `postgresql://...-pooler.../neondb?sslmode=require` | Yes |
| `DATABASE_URL_UNPOOLED` | `postgresql://.../neondb?sslmode=require` | Recommended |
| `DB_SSL` | `true` | Yes |
| `DB_POOL_MAX` | `3` | Recommended |
| `JWT_ACCESS_SECRET` | 64-char random hex | Yes |
| `JWT_REFRESH_SECRET` | 64-char random hex | Yes |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Yes |
| `JWT_REFRESH_EXPIRES_DAYS` | `30` | Yes |
| `API_KEY_ENCRYPTION_SECRET` | 64-char random hex (32 bytes) | Yes |
| `PLATFORM_AI_PROVIDER` | `openai_compatible` (for Groq) or `gemini` | Yes |
| `GROQ_API_KEY` | Your Groq API key (if using Groq) | Optional* |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Optional |
| `GROQ_BASE_URL` | `https://api.groq.com/openai/v1` | Optional |
| `PLATFORM_GEMINI_API_KEY` | Your Gemini API key (if using Gemini) | Optional* |
| `PLATFORM_GEMINI_MODEL` | `gemini-2.5-flash` | Optional |
| `MAX_IMAGE_SIZE_MB` | `50` | Optional |
| `MAX_FILE_SIZE_MB` | `50` | Optional |
| `NO_AUTH` | `false` | Yes |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Your SMTP credentials | Optional |

*\*Provide either `GROQ_API_KEY` or `PLATFORM_GEMINI_API_KEY` (or users can add their own key under Profile → Settings → AI API Keys).*

---

## 8. Deploy

Click **Deploy** in Vercel (or push to `main`). Once deployed, copy your assigned `https://your-project.vercel.app` URL and make sure `APP_URL` and `CLIENT_URL` in Vercel match that exact URL, then redeploy once if you updated them after the first deploy.

---

## 9. Test the Deployed Application

1. **Health Check**: Visit `https://your-project.vercel.app/api/health` → expect `{"ok":true,"service":"CAMPUS API",...}`.
2. **Auth & Cookies**: Register a new account, log out, log back in, and refresh the page to confirm `campus_refresh` HttpOnly cookie rotation succeeds over HTTPS.
3. **Neon File Upload & Retrieval**:
   - Upload a profile avatar or PDF/image note under 4 MB.
   - Confirm it renders in Feed/Profile and downloads with the correct filename and MIME type.
   - Verify a private file URL without a valid `?token=` or auth header returns `403`.
4. **AI Features**: Send a prompt in **Chat → AI Assistant** (and analyze a downloaded PDF) and verify Profile custom API key overrides work.
5. **Real-Time Chat & Notifications**: Open two browser sessions, send a chat message, and verify message delivery and notifications.

---

## 10. Troubleshooting

- **`Missing required production environment variables`**: Confirm `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `API_KEY_ENCRYPTION_SECRET` are saved for the Production environment in Vercel and redeploy.
- **`413 Content Too Large` on file upload**: Files larger than 3 MB are uploaded in 3 MB chunks automatically by the client; keep `MAX_FILE_SIZE_MB` up to `50` as needed (note Vercel serverless responses above 4.5 MB still require range requests or direct hosting if downloaded in one unchunked response).
- **Refresh cookie not persisting**: Confirm `NODE_ENV=production`, `APP_URL` and `CLIENT_URL` both start with `https://` and match your Vercel domain, and cookies are enabled.
- **Database SSL or connection errors**: Verify `DATABASE_URL` includes `?sslmode=require` and `DB_SSL=true`.
- **Socket.IO disconnects frequently**: Ensure **Fluid Compute** is enabled on Vercel; for multi-instance broadcasting across serverless workers, add `@socket.io/redis-adapter`.
