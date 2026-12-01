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
needed — it runs in **memory mode**, which is perfect for testing: everything
works, but the data resets when you stop the server. Leave this terminal running.

---

## 2. Frontend — port 5173 (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173**.

The Vite dev server proxies `/api` to `http://localhost:4000`, so there is no CORS
setup to do and nothing to configure.

---

## 3. A filled-in demo account (optional, one time)

With the backend still running, in a third terminal:

```bash
cd frontend
node scripts/seed-demo.mjs
```

Creates the fictional patient **Asha Rao** with four medicines, today's schedule,
dose history and health readings.

Sign in at http://localhost:5173/login with:

```
asha@example.com
password123
```

Or just click **Create an account** and register your own — you will be asked for
a timezone, which is what makes the reminder times correct.

---

## Useful commands

| What | Command |
|---|---|
| Frontend dev server | `cd frontend && npm run dev` |
| Frontend production build | `cd frontend && npm run build && npm run preview` |
| Backend dev server | `cd backend && npm run dev` |
| Backend tests (55 of them) | `cd backend && npm test` |
| Re-seed demo data | `cd frontend && node scripts/seed-demo.mjs` |

## If something goes wrong

- **Blank page / "Cannot reach the MEDTRACK server"** — the backend is not
  running, or not on port 4000. Check terminal 1.
- **Port already in use** — stop the other process, or run the backend with
  `PORT=4001 npm run dev` and set `VITE_PROXY_TARGET=http://localhost:4001` for the
  frontend.
- **Windows PowerShell blocks npm** — run
  `Set-ExecutionPolicy -Scope Process RemoteSigned` once in that terminal.
- **`npm install` is slow** — it is ~170 packages for the frontend and ~150 for the
  backend; the first run takes a couple of minutes.

## What is where

```
frontend/   React + Vite + Tailwind UI
  docs/FEATURES_AND_GAPS.md   what works, what is planned, backend issues
backend/    Node + TypeScript + Fastify API (memory mode by default)
```

This is a buildathon project, not a medical device: it records and reminds, it does
not diagnose.
