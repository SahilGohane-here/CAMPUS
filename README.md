# CAMPUS – An AI-Powered Educational Social Networking and Learning Platform

**Tagline:** *Learn Together. Share Knowledge. Study Smarter.*

CAMPUS is a responsive full-stack educational social networking, virtual classroom, messaging, and AI study platform built for students, teachers, and educational communities.

---

## Core Architecture

- **Frontend (`client/`)**: React.js, Tailwind CSS, React Router DOM, Lucide React Icons, PDF.js (`pdfjs-dist`), JSZip, Socket.IO client, Progressive Web App (`manifest.json`, `sw.js`, `offline.html`).
- **Backend (`server/`)**: Node.js, Express.js REST API, Socket.IO real-time messaging/notifications, JWT access + HttpOnly rotating refresh tokens, `bcryptjs` password hashing, Zod validation, Helmet, CORS, rate limiting.
- **Vercel Entry Point (`api/index.js` + `vercel.json`)**: Single-project full-stack deployment serving the Vite SPA and `/api/*` + `/socket.io/*` from one domain.
- **Database & File Storage (`server/migrations/`, `server/src/storage/pgStorageService.js`)**: Neon PostgreSQL (`pg` with SSL, parameterized SQL, transactions, UUID primary keys) for both relational records and binary file storage (`BYTEA` in `stored_files`).
- **AI System (`server/src/ai/`)**: Provider-independent adapter layer supporting Groq (`openai_compatible` default), Google Gemini, OpenAI, Anthropic, and custom HTTPS endpoints with AES-256-GCM encrypted BYOK storage in Profile, SSRF protection, model capability checks, and permission-scoped RAG.

---

## Setup Instructions (Local VS Code)

1. **Configure `.env`**
   Copy `.env.example` to `.env` (or edit `.env`) and paste your Neon `DATABASE_URL` and AI key (`GROQ_API_KEY` or `PLATFORM_GEMINI_API_KEY`).

2. **Install Dependencies & Run Migrations**
   ```bash
   npm --prefix server install
   npm --prefix client install
   npm run migrate
   ```

3. **Run in Development**
   ```bash
   # Terminal 1: Express + Socket.IO backend (http://localhost:5000)
   npm run dev:server

   # Terminal 2: Vite React frontend (http://localhost:5173)
   npm run dev:client
   ```

4. **Test & Build**
   ```bash
   npm test
   npm run build
   ```

---

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for complete step-by-step instructions to deploy both frontend and backend through **one Vercel project** backed by **Neon PostgreSQL**.
