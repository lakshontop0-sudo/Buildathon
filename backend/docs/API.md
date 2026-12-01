# MEDTRACK API reference (v1)

Base URL: `http://localhost:4000` (dev). All responses are JSON.

## Authentication

The API uses Supabase Auth under the hood, but the frontend only needs these
endpoints — it never talks to the database directly and never holds a secret key.

1. `POST /api/auth/register` → returns a session
2. `POST /api/auth/login` → returns a session
3. Send `Authorization: Bearer <session.accessToken>` on every other request
4. `POST /api/auth/refresh` with `{ refreshToken }` when the token expires
5. `POST /api/auth/logout` clears the session server-side

```jsonc
// POST /api/auth/register
{
  "email": "asha@example.com",
  "password": "at-least-8-chars",
  "fullName": "Asha Rao",
  "role": "patient",            // "patient" | "caregiver"
  "timezone": "Asia/Kolkata"    // IANA zone; drives dose timing
}
// 200
{
  "session": { "accessToken": "...", "refreshToken": "...", "expiresAt": 1767... },
  "user": { "id": "uuid", "email": "asha@example.com" },
  "profile": { "id": "uuid", "fullName": "Asha Rao", "role": "patient", "timezone": "Asia/Kolkata", ... },
  "emailConfirmationRequired": false
}
```

If `emailConfirmationRequired` is `true`, the Supabase project has email
confirmation switched on and `session` is `null`: the user must confirm before
signing in. The frontend should show that instead of treating it as a failure.

## Errors

Every failure uses the same shape:

```jsonc
{ "error": { "code": "VALIDATION_ERROR", "message": "Some fields need attention",
             "details": [{ "path": "timings", "message": "Array must contain at least 1 element" }] } }
```

| HTTP | code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body/query failed validation (see `details`) |
| 401 | `UNAUTHENTICATED` | Missing, invalid or expired token |
| 403 | `FORBIDDEN` | Authenticated but not allowed (e.g. caregiver not assigned) |
| 404 | `NOT_FOUND` | No such record, or not visible to this caller |
| 409 | `CONFLICT` / `STALE_DOSE` | Duplicate, or a dose that was already corrected |
| 422 | `INVALID_STATE` | Valid request, wrong state (dose already recorded, not due yet) |
| 500 | `INTERNAL` | Unexpected server error |

Access rules are enforced server-side on every request: a patient sees only their
own records, a caregiver only patients with an **active assignment**. `404` and
`403` are deliberately similar so an id cannot be probed.

---

## Medicines

| Method | Path | Notes |
|---|---|---|
| GET | `/api/medicines?patientId=&includeInactive=` | List (default: active only) |
| GET | `/api/medicines/:id` | Detail with timings + active schedule version |
| POST | `/api/medicines` | Create — patient only |
| PUT | `/api/medicines/:id` | Edit — patient only |
| DELETE | `/api/medicines/:id` | Soft delete; history preserved |

```jsonc
// POST /api/medicines
{
  "name": "Metformin",
  "form": "tablet",                 // tablet|capsule|liquid|injection|inhaler|topical|other
  "strength": "500 mg",
  "instructions": "Take with food",
  "startDate": "2026-06-01",        // YYYY-MM-DD, local date
  "endDate": null,                  // optional
  "stockInitial": 30,
  "stockUnit": "tablet",
  "lowStockThreshold": 8,
  "refillLeadDays": 3,
  "timings": [
    { "slotLabel": "Morning", "timeOfDay": "08:00", "daysOfWeek": [0,1,2,3,4,5,6], "quantity": 1 },
    { "slotLabel": "Night",   "timeOfDay": "20:00", "daysOfWeek": [0,1,2,3,4,5,6], "quantity": 1 }
  ]
}
// 200
{ "medicine": { ... }, "timings": [ ... ], "schedule": { "id": "...", "version": 1, "status": "active" } }
```

`daysOfWeek`: `0` = Sunday … `6` = Saturday.

**Editing timings versions the schedule.** The response carries the new
`schedule.version`; the previous version is closed and its unconfirmed future doses
are cancelled. Recorded doses are never touched. Response of `DELETE`:
`{ "ok": true, "closedScheduleIds": [...], "cancelledDoseIds": [...] }`.

## Stock

| Method | Path | Notes |
|---|---|---|
| GET | `/api/medicines/:id/stock` | Remaining, low stock, days of supply |
| GET | `/api/medicines/:id/ledger` | Full stock history |
| POST | `/api/medicines/:id/refill` | `{ quantity, note? }` — adds stock |
| POST | `/api/medicines/:id/stock-adjust` | `{ delta, note }` — +/- correction, cannot go below 0 |

```jsonc
// GET /api/medicines/:id/stock
{
  "medicineId": "uuid", "name": "Metformin", "unit": "tablet",
  "stockInitial": 30, "consumed": 4, "added": 20, "remaining": 46,
  "lowStockThreshold": 8, "isLowStock": false,
  "dailyUsage": 2, "daysRemaining": 23,
  "refillBy": "2026-07-06", "refillReminder": false
}
```

`remaining = stockInitial + added − consumed`, derived from the ledger. A dose can
only move stock once: the ledger is unique on `(dose_log_id, reason)`, so a retried
confirmation or an edited dose cannot decrement twice.

## Schedule and doses

| Method | Path | Notes |
|---|---|---|
| GET | `/api/schedules?date=YYYY-MM-DD&days=1&patientId=` | Today's (or N days') doses, generated on read |
| GET | `/api/schedules/published` | Per medicine: timings + active schedule version |
| GET | `/api/dose-logs?from&to&status&medicineId&patientId=` | Dose history |
| POST | `/api/dose-logs` | `{ doseId, status, note? }` — record a dose |
| POST | `/api/dose-logs/:id/confirm` | Same as above, id in the path |
| POST | `/api/dose-logs/:id/correct` | `{ status, reason, quantity? }` — append-only correction |
| GET | `/api/dose-logs/:id/history` | Every version of that dose slot |

```jsonc
// GET /api/schedules?date=2026-06-15
{
  "patientId": "uuid", "date": "2026-06-15", "days": 1,
  "doses": [{
    "id": "uuid", "medicineId": "uuid", "medicineName": "Metformin",
    "scheduledFor": "2026-06-15T02:30:00.000Z",   // UTC instant
    "localDate": "2026-06-15", "slotLabel": "Morning",
    "quantity": 1, "status": "pending",
    "confirmedBy": null, "confirmedRole": null, "confirmedAt": null,
    "isOverdue": false
  }]
}
```

```jsonc
// POST /api/dose-logs/:id/confirm   { "status": "taken", "note": "after breakfast" }
{
  "dose": { "id": "uuid", "status": "taken", "confirmedRole": "patient",
            "confirmedAt": "2026-06-15T02:35:10.000Z", ... },
  "stockDelta": -1,
  "idempotent": false
}
```

Rules the frontend can rely on:

- Repeating the **same** confirmation returns `"idempotent": true` and
  `stockDelta: null` — safe to retry on a flaky connection.
- Confirming a dose that is already recorded with a **different** status returns
  `422 INVALID_STATE`. Use `/correct` instead; the UI should offer "correct record".
- A dose more than 12 hours in the future returns `422` ("not due yet").
- A correction returns the new row plus `previousDose` (now `superseded`) and the
  `stockDelta` applied. Nothing is deleted: `/history` shows both rows.

`status` values: `pending`, `taken`, `skipped`, `missed`, `cancelled`, `superseded`.

## Reminders

| Method | Path | Notes |
|---|---|---|
| GET | `/api/reminders/upcoming?withinMinutes=60&patientId=` | Due soon + already overdue |
| GET | `/api/reminders/overdue?patientId=` | Past due, still unconfirmed |
| GET | `/api/reminders/rules?patientId=` | Escalation thresholds |
| PUT | `/api/reminders/rules` | `{ overdueAfterMinutes, escalateAfterMinutes, enabled }` |
| POST | `/internal/reminders/sweep` | Cron/Edge Function only, header `x-sweep-token` |

The sweep marks doses past the grace period as `missed` and records
`caregiver_notifications` for doses past the escalation threshold. It is
idempotent. **It does not push anything** — a notification service consumes
`caregiver_notifications`. In-app reminders come from `/api/reminders/upcoming`.

## Caregivers

| Method | Path | Notes |
|---|---|---|
| GET | `/api/caregiver/patients` | Assigned patients (active only) |
| GET | `/api/caregiver/patients/:id/schedule?date=` | Authorised schedule view |
| GET | `/api/caregiver/patients/:id/doses?from&to` | Dose statuses |
| POST | `/api/caregiver/doses/:id/confirm` | `{ status, note? }` — recorded with the caregiver's id |
| GET | `/api/caregiver/activity?patientId=&from=&to=` | What this caregiver confirmed and was alerted about |
| POST | `/api/caregiver/assignments` | Patient only: `{ caregiverId, relationship?, canConfirm? }` |
| DELETE | `/api/caregiver/assignments/:id` | Revoke (record kept, `status: "revoked"`) |

A caregiver cannot read or confirm anything for a patient without an active
assignment (`403`), even if they know the patient id.

## Health records

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health-records?type=&from=&to=&limit=&patientId=` | Newest first |
| GET | `/api/health-records/latest?patientId=` | Latest reading per metric |
| POST | `/api/health-records` | Body depends on `recordType` |

```jsonc
{ "recordType": "blood_pressure", "systolic": 128, "diastolic": 82, "note": "After breakfast" }
{ "recordType": "blood_glucose",  "value": 104, "unit": "mg/dL" }
{ "recordType": "heart_rate",     "value": 72 }
{ "recordType": "body_temperature", "value": 37.1, "unit": "C" }
{ "recordType": "weight",         "value": 68.4, "unit": "kg" }
{ "recordType": "symptom",        "severity": 3, "note": "Headache since morning" }
{ "recordType": "observation",    "note": "Slept badly" }
```

Plausibility ranges are enforced (`systolic` 50–300, `diastolic` 30–200, glucose
20–800, heart rate 20–300, temperature 30–45, weight 1–500, severity 1–5).
These are **records, not diagnoses** — the API never returns an interpretation.

## Reports

| Method | Path | Notes |
|---|---|---|
| GET | `/api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD&patientId=` | Adherence + weekly + per medicine + stock |
| GET | `/api/reports/stock?patientId=` | Stock summary only |
| GET | `/api/reports/refill-alerts?patientId=` | Items needing a refill |

```jsonc
{
  "patientId": "uuid", "from": "2026-06-01", "to": "2026-06-15",
  "timezone": "Asia/Kolkata", "generatedAt": "2026-06-15T12:00:00.000Z",
  "totals": { "due": 28, "taken": 24, "skipped": 2, "missed": 1, "unconfirmed": 1,
              "cancelled": 3, "adherenceRate": 85.7 },
  "weekly": [ { "weekStart": "2026-06-08", "due": 14, "taken": 13, "adherenceRate": 92.9, ... } ],
  "byMedicine": [ { "medicineId": "uuid", "name": "Metformin", "due": 14, "taken": 14, "adherenceRate": 100 } ],
  "stock": [ { "name": "Metformin", "remaining": 46, "isLowStock": false, ... } ]
}
```

Definitions (important, so the numbers match what the UI shows):

- `due` = doses that should have been taken in the window and whose time has
  passed. Future doses inside the window are **not** counted.
- `adherenceRate = taken / due × 100`, one decimal. `null` when nothing was due.
- `skipped` and `missed` count against adherence; `unconfirmed` (past due, not yet
  auto-marked) counts against it too.
- `cancelled` (schedule changed / medicine removed) is reported separately and never
  counted as missed.
- A corrected dose counts once — only the current row is counted.
- `weekly[].weekStart` is the Monday of the ISO week, in the patient's timezone.

## Internal

| Method | Path | Auth |
|---|---|---|
| GET | `/health` | none — liveness + current data mode |
| POST | `/internal/reminders/sweep` | header `x-sweep-token: $REMINDER_SWEEP_TOKEN` |

Schedule it every 5–15 minutes (cron, Supabase scheduled Edge Function, or a
platform scheduler). It is safe to run concurrently and repeatedly.
