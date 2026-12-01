# MEDTRACK frontend — what works, what is missing, what the backend needs

Written against the backend in `MEDTRACK backend.zip` (API v1, Fastify +
Supabase). Everything below was established by reading `docs/API.md`,
`docs/COORDINATION.md`, the route table in `src/api/server.ts` and by calling the
running API — not by assumption.

---

## 1. Features that work today

All of these are wired to real endpoints and were exercised against the running
backend (`DATA_MODE=memory`).

| Feature | Endpoint(s) | Notes |
|---|---|---|
| Register / login / logout | `POST /api/auth/register`, `/login`, `/logout` | Handles `emailConfirmationRequired: true` with a dedicated screen instead of a fake error |
| Session restore on reload | `GET /api/auth/me` | Tokens in `sessionStorage`, profile re-fetched |
| Silent token refresh | `POST /api/auth/refresh` | One refresh then one retry on `401`; failed refresh signs out cleanly |
| Dashboard | `/api/schedules`, `/api/reports`, `/api/medicines`, `/api/reports/refill-alerts`, `/api/health-records/latest`, `/api/reminders/upcoming` | Every number comes from the API |
| Medicine list, search, filter, sort | `GET /api/medicines` | Client-side search/sort on the returned set |
| Add medicine with multiple timings | `POST /api/medicines` | Day-of-week picker, quantity per slot, live "days of supply" estimate |
| Edit medicine (versioned schedule) | `PUT /api/medicines/:id` | Shows the new `schedule.version` in the success toast |
| Delete medicine | `DELETE /api/medicines/:id` | Confirmation dialog; reports cancelled future doses |
| Medicine detail | `GET /api/medicines/:id`, `/:id/stock`, `/:id/ledger` | Timings, stock dial with remaining/days-left, append-only ledger |
| Refill / stock adjustment | `POST /:id/refill`, `POST /:id/stock-adjust` | Adjustment requires a reason |
| Today's schedule | `GET /api/schedules?date&days` | Generated on read, per the backend design |
| Week view | `GET /api/schedules?date&days=7` | Day columns with status dots, click through to the day |
| Dose confirm | `POST /api/dose-logs/:id/confirm` | `idempotent: true` is treated as success, not an error |
| Already-recorded handling | — | `422 INVALID_STATE` opens the correction flow, with the backend's message |
| Dose correction | `POST /api/dose-logs/:id/correct` | Reason required, previous row kept as `superseded` |
| Per-dose history | `GET /api/dose-logs/:id/history` | Timeline of every version of the slot |
| Dose history by range | `GET /api/dose-logs?from&to&status` | Status filter, date range, per-row history |
| Stock overview + alerts | `GET /api/reports/stock`, `/api/reports/refill-alerts` | Low-stock banner and per-medicine bars |
| Health records | `GET/POST /api/health-records`, `/latest` | Type-specific form fields, plausibility errors shown per field |
| Health charts | `GET /api/health-records?from&to` | Line chart per metric, BP shows systolic + diastolic |
| Reports | `GET /api/reports` | Totals, weekly bars, outcomes donut, per-medicine table, stock, CSV export |
| Caregiver access grant | `POST /api/caregiver/assignments` | Relationship + "may confirm doses" |
| Caregiver access revoke | `DELETE /api/caregiver/assignments/:id` | By assignment id (see gap 3) |
| Caregiver workspace | `GET /api/caregiver/patients`, `/patients/:id/schedule`, `POST /api/caregiver/doses/:id/confirm` | `403` is rendered as "you don't have access", never as a crash |
| Caregiver activity | `GET /api/caregiver/activity` | Confirmations and escalations |
| In-app reminders | `GET /api/reminders/upcoming` | Topbar badge + overdue banner, polled every 5 minutes |
| Route protection | — | Guests are redirected to `/login` with a `from` state; signed-in users skip the marketing pages |

Not exercised by clicking in this pass (code reviewed only): registration
submit, medicine edit, delete confirmation, refill/adjust dialogs, add-health-
reading submit, CSV download, and the caregiver screens (needs an assigned
account).

---

## 1b. Added in the second iteration

| Feature | Endpoint(s) | Notes |
|---|---|---|
| AI assistant, 3 languages | `POST /api/assistant/chat` | Floating assistant. The server builds the data context from the caller's own records; the client never sends it, so it cannot be spoofed. Answers in English, Hindi or Kannada — detected from the script or chosen in the panel. |
| Emergency guardrail | — | Red-flag phrases (chest pain, can't breathe, overdose…) short-circuit to "call emergency services" before any other logic runs. |
| Prescription records | `GET/POST/DELETE /api/prescriptions` | Doctor, date, notes, linked medicine. No file upload — labelled as such. |
| Audit trail | `GET /api/audit-logs` + Activity page | Written by a server hook on every successful mutating call, so no service needed instrumenting. Append-only, filterable. |
| Notifications | `GET /api/notifications`, `POST /api/notifications/read` | Overdue doses, low stock, next dose; bell panel with unread count. |
| Profile & timezone editing | `PUT /api/auth/me` | Name, phone, IANA timezone. |
| Data export | `GET /api/export` | "Download my data" — the honest in-app answer to backups. |
| Optional LLM upgrade | env | `ASSISTANT_API_KEY` switches the same assistant to OpenAI or Gemini with identical rules and context. |

## 2. Screens that are deliberately "not available"

These are shown as a **planned** screen with the exact endpoint they need, never
as a working feature. See `/app/roadmap`.

| Feature | Why it is not built |
|---|---|
| Prescription **file** upload | The record exists; attaching the scan needs object storage (bucket + signed URLs) |
| Backup & restore | Database-level operation for an administrator; the app offers a data export instead |
| Push / background notifications | In-app notifications work; background push needs a worker consuming `caregiver_notifications` |
| Forgot password | No `POST /api/auth/forgot-password` yet |
| Caregiver invite by email | Assignment needs a caregiver profile id; no email lookup route |

---

## 3. Backend issues and missing endpoints found

Ordered by how much they hurt the frontend.

### Bugs

**B1 — Optional text fields reject an explicit `null`.**
`POST /api/medicines` returns `400 VALIDATION_ERROR`
`[{ "path": "strength", "message": "Expected string, received null" }]` for any
of `strength`, `instructions`, `endDate`, or a timing's `slotLabel`. A client
naturally sends `null` for "empty". Either accept `null` (`.nullable().optional()`)
or document "omit the key". Worked around by omitting empty fields.

**B2 — Date-range `to` is exclusive, and a bare date silently returns nothing.**
`GET /api/health-records?from=2026-11-02&to=2026-12-01` returns **0 records**
even though six exist on 2026-12-01 (`measured_at` 07:30Z > midnight).
`GET /api/dose-logs?from=…&to=2026-12-01` behaves the same. Two options: make
`to` inclusive of the whole day when a date-only string is given, or document
that it must be a full instant. The frontend now sends `T00:00:00Z` /
`T23:59:59Z` instants computed from the patient's timezone.

**B3 — No CORS.** Handled with the Vite dev proxy; a separate production origin
will need `@fastify/cors` on the backend.

### Missing endpoints

| Needed for | Endpoint |
|---|---|
| Family access list (currently the patient cannot see who has access) | `GET /api/caregiver/assignments?patientId=` |
| Prescription file upload | storage bucket + `POST /api/prescriptions/:id/file` |
| Revoke without keeping the id by hand | return assignment ids in a list, or accept `caregiverId` on DELETE |
| Profile editing / timezone change | `PUT /api/auth/me` |
| Forgot password | `POST /api/auth/forgot-password` |
| Patient-facing audit trail | `GET /api/audit-logs` |
| Prescriptions | `POST/GET /api/prescriptions` + storage bucket policies |
| Backups | `GET /api/backups`, `POST /api/backups/:id/restore` |
| Notifications | a consumer for `caregiver_notifications` (backend's own note) |
| One round trip for the dashboard | `GET /api/dashboard` (see below) |

### Cosmetic

- A weekly medicine reports `dailyUsage: 0.143` — correct arithmetic, ugly in a
  UI. `"~1 per week"` would be kinder than `"0.143/day"`.
- `POST /api/health-records` returns the record object directly while
  `GET /api/health-records` wraps it in `{ records }`. Consistent envelopes would
  make the service layer simpler.

---

## 4. Answers to the open questions in `docs/COORDINATION.md`

1. **"Which fields do you need on the today card that `DoseView` does not return
   yet?"** — None. `id`, `medicineName`, `slotLabel`, `scheduledFor`, `status`,
   `quantity`, `medicineUnit`, `confirmedRole`, `isOverdue` and `localDate` cover
   every dashboard and schedule element. The one addition that would help is
   `instructions` (or a `medicineStrength`) on the dose, so a dose row can show
   "500 mg · with food" without a second request per medicine.

2. **"Do you want a single `GET /api/dashboard`?"** — Yes, it would remove five
   parallel requests on the busiest screen (`schedules`, `reports`,
   `refill-alerts`, `health-records/latest`, `reminders/upcoming`). Not urgent —
   the current page loads fine — but it is the obvious next optimisation.

3. **Timezone** — done: `profile.timezone` drives every render, `scheduledFor` is
   never formatted as UTC, and date-only fields are treated as already-local.
