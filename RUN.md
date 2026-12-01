# MEDTRACK — run it in VS Code

You need **Node.js 20 or newer** (`node --version` to check).

Two terminals. The backend must be running before the frontend can show data.

---

## 1. Backend — port 4000

```bash
cd backend
npm install
npm run dev
```

It prints `MEDTRACK backend listening on :4000 (memory)`. No Supabase keys are
needed — it runs in **memory mode**, which is perfect for a demo: everything
works, but data resets when you stop the server. Leave this terminal running.

---

## 2. Frontend — port 5173 (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173**.

The Vite dev server proxies `/api` to `http://localhost:4000`, so there is no CORS
setup to do.

---

## 3. The demo account (one time, backend still running)

```bash
cd frontend
node scripts/seed-demo.mjs
```

Creates the fictional patient **Asha Rao** with four medicines, today's schedule,
dose history, health readings and a prescription.

Sign in at http://localhost:5173/login with `asha@example.com` / `password123`,
or click **Sign in to the demo account** if you created a `.env.local` (see below).

---

## 4. The AI assistant

Bottom-right on every app screen: **Ask MEDTRACK**. It answers in **English,
हिंदी and ಕನ್ನಡ** — switch with the language buttons inside the panel, or just
type in the language you want.

It works out of the box with **no API key**: it answers from your own records
(next dose, adherence, low stock, latest readings, how to log or correct a dose)
and refuses to diagnose anything.

To upgrade it to a real hosted model, create `backend/.env`:

```
ASSISTANT_PROVIDER=openai          # or: gemini
ASSISTANT_API_KEY=sk-...
ASSISTANT_MODEL=gpt-4o-mini        # gemini-2.0-flash
```

Same data, same safety rules, better free-form conversation.

---

## Useful commands

| What | Command |
|---|---|
| Frontend dev server | `cd frontend && npm run dev` |
| Frontend production build | `cd frontend && npm run build && npm run preview` |
| Backend dev server | `cd backend && npm run dev` |
| Backend tests (55 of them) | `cd backend && npm test` |
| Re-seed demo data | `cd frontend && node scripts/seed-demo.mjs` |

## Optional: one-click demo button on the login screen

Create `frontend/.env.local`:

```
VITE_DEMO_EMAIL=asha@example.com
VITE_DEMO_PASSWORD=password123
```

## If something goes wrong

- **Blank page / "Cannot reach the MEDTRACK server"** — the backend is not
  running, or not on port 4000.
- **Port already in use** — `PORT=4001 npm run dev` in the backend, and
  `VITE_PROXY_TARGET=http://localhost:4001` for the frontend.
- **Windows PowerShell blocks npm** — run
  `Set-ExecutionPolicy -Scope Process RemoteSigned` once in that terminal.

## What is where

```
frontend/   React + Vite + Tailwind UI, the assistant widget
  docs/FEATURES_AND_GAPS.md   what works, what is planned, backend issues
backend/    Node + TypeScript + Fastify API, assistant service, migrations
  supabase/migrations/0003_extras.sql   prescriptions, audit, notifications
```

This is a buildathon project, not a medical device: it records and reminds, it does
not diagnose.
