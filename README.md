# MEDTRACK

Smart Medication & Family Healthcare Management Platform — buildathon project.

```
medtrack/
  frontend/    React + Vite + Tailwind          (this branch — Member 1)
  backend/     Node + TypeScript + Fastify      (Member 2's branch)
  database/    PostgreSQL schema, RLS, backups  (Member 3's branch)
```

This branch carries the frontend only. The backend is supplied separately by
Member 2; `frontend/` is built strictly against its `docs/API.md`.

Each part has its own README with setup steps and its own contract document:

- `frontend/README.md` — how to run it, design system, integration decisions
- `frontend/docs/FEATURES_AND_GAPS.md` — what works, what is planned, backend issues
- `backend/docs/API.md` — the API contract (source of truth for the frontend)
- `backend/docs/COORDINATION.md` — the backend's notes to the other members
- `database/docs/API_FOR_MEMBER2.md` — the schema contract

## Running the whole thing locally

```bash
# 1. backend (memory mode needs no Supabase keys) — from Member 2's backend project
cd backend && npm install && npm run dev        # :4000

# 2. frontend
cd frontend && npm install && npm run dev       # :5173, proxies /api to :4000

# 3. (optional) a populated demo account
cd frontend && node scripts/seed-demo.mjs       # asha@example.com / password123
```

Memory mode is temporary: data is lost when the backend restarts. Applying the
SQL migrations to a real Supabase project is still pending (see
`database/README.md`, "Known limits").
