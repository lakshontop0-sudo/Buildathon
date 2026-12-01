# MEDTRACK — Frontend

React + Vite + Tailwind frontend for **MEDTRACK — Smart Medication & Family
Healthcare Management Platform**, built against the supplied backend
(`docs/API.md` is treated as the contract, not a suggestion).

```bash
npm install
cp .env.example .env.local     # optional: set VITE_DEMO_EMAIL/PASSWORD for the demo button
npm run dev                    # http://localhost:5173
npm run build                  # production bundle in dist/
```

The backend must be running on `http://localhost:4000` (`npm run dev` in the
backend, which starts in memory mode without Supabase keys). In development the
frontend proxies `/api` to it, so both run on one origin and **no CORS change is
needed on the backend** — see "Integration decisions" below.

---

## What you get

| Area | Page | Route |
|---|---|---|
| Marketing site | Landing page with product preview | `/` |
| Auth | Login, Register, Forgot password (honest "not available") | `/login`, `/register`, `/forgot-password` |
| Dashboard | Greeting, today's progress, adherence ring, weekly chart, refill alerts, health snapshot, next-up timeline | `/app` |
| Medicines | List, search / filter / sort, create, edit, detail, delete | `/app/medicines…` |
| Schedule | Day view, week grid, dose history, confirm, **correct** with reason, per-dose history | `/app/schedule` |
| Stock | Overview, low-stock alerts, ledger, refill, adjustment | `/app/stock` |
| Health | Latest cards, per-metric charts, date range, add reading, all records | `/app/health` |
| Reports | Totals, weekly adherence, outcomes donut, per-medicine table, stock, refill alerts, CSV | `/app/reports` |
| Family | Grant / revoke caregiver access | `/app/family` |
| Caregiver | Assigned patients, their schedule, confirm doses | `/app`, `/app/care` |
| Product gaps | "Coming next" — planned features, clearly labelled | `/app/roadmap` |
| Account | Profile, timezone, session, security notes | `/app/settings` |

`docs/FEATURES_AND_GAPS.md` is the deliverable list: what works, what awaits the
backend, and the backend issues found while integrating.

---

## Structure

```
src/
  components/
    layout/     AppShell (sidebar + topbar + reminder banner), AuthLayout
    ui/         Logo, Field/Input/Select/Textarea, Modal/ConfirmDialog,
                ProgressRing, Bits (skeletons, empty/error states, badges)
    domain/     DoseRow — one dose, its states and its actions
  context/      AuthContext (session + profile), ToastContext
  hooks/        useAsync (loading / error / reload, last request wins)
  pages/        one file per screen
  services/     api.js + authService, medicineService, scheduleService,
                healthService, caregiverService, reportService
  utils/        datetime.js — timezone-safe formatting
```

Nothing calls `fetch` outside `services/api.js`; nothing reads
`import.meta.env` outside `services/api.js` and the demo-account block.

---

## Integration decisions worth knowing

**1. Tokens live in `sessionStorage`, not `localStorage`.**
They die with the tab and are not shared across tabs, so there is no long-lived
credential sitting on disk for a later XSS to lift. Passwords are never stored.

**2. One refresh, then one retry.** A `401` triggers `POST /api/auth/refresh`
with the stored refresh token, the new session is written, and the original
request is retried once. If the refresh fails, the session is cleared and the app
signs out instead of sitting in a broken half-state.

**3. Optional text fields are omitted, never sent as `null`.** The backend's zod
schemas accept a missing field but reject an explicit `null`
(`"Expected string, received null"`). `MedicineForm` builds the payload
field-by-field for that reason. This is logged as a backend issue too — either
behaviour is fine, it just needs to be consistent.

**4. Date ranges are sent as exact instants.** `GET /api/health-records` and
`GET /api/dose-logs` compare `from`/`to` against `timestamptz` and treat `to` as
exclusive, so a bare `2026-12-01` returns nothing for that day.
`utils/datetime.js#dayRangeUtc` converts the patient's local day boundaries into
UTC instants, which is correct for half-hour zones like `Asia/Kolkata` too.

**5. Timezones.** `scheduledFor` is a UTC instant and is always rendered in
`profile.timezone` (`Asia/Kolkata` for the demo). Date-only fields
(`startDate`, `weekStart`, `localDate`) are already local calendar dates and are
never shifted.

**6. Corrections, not overwrites.** Confirming an already-recorded dose with a
different status returns `422 INVALID_STATE`; the UI then opens the correction
flow, which requires a reason and calls `/api/dose-logs/:id/correct`. The old row
is kept as `superseded` and the history modal shows both.

**7. Dev proxy instead of CORS.** `vite.config.js` proxies `/api` and `/health`
to `:4000`. If you serve the built app from another origin, set
`VITE_API_BASE_URL` and enable CORS on the backend — the one thing the frontend
cannot solve for itself.

---

## Design system

- **Colour:** navy `#0a182c` → `#122640`, brand blue `#346ef7`, cyan `#22d3ee`,
  mint `#10b981` for success, amber/red only for warnings and misses.
- **Type:** Sora for headings, Inter for text (Google Fonts, `display=swap`).
- **Surface:** white cards, 1px `navy-900/6%` ring, `shadow-soft`, 16px radius,
  hover lift of 2px — no drop-shadow soup, no excessive rounding.
- **Motion:** one 500ms fade-up on entry, 150–200ms transitions on interaction,
  skeleton shimmer while loading. Nothing loops.
- **States:** every data surface has loading (skeleton), empty, error (with
  retry) and success (toast) variants.

---

## Verification done in this pass

Exercised end-to-end in a real browser against the running backend: sign-in
(form + demo button), dashboard with live data, medicines list, create medicine
through the form, medicine detail, schedule day view, dose confirmation, dose
**correction** with reason, reports (totals, charts, tables), stock overview,
health records with charts, and the route guards.

Implemented and reviewed but **not clicked through** in this pass: registration
submit, medicine edit, delete confirmation, refill / adjust dialogs, add-health-
reading submit, week view, CSV export, caregiver pages (no caregiver account was
assigned), and small-screen layout. The backend was in `DATA_MODE=memory`, so all
data resets when it restarts.
