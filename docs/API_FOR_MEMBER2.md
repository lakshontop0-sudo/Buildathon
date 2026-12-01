# MEDTRACK — database contract for Member 2 (application / medicine logic)

Everything below is already built and tested. You write against it; you do not
need to create tables, policies or triggers. If something here does not fit the
app, say so **before** changing it — see "Changing the schema" at the end.

Client: `supabase-js` with the **anon key only**. Never the `service_role` key —
it bypasses all the security below.

---

## 1. Who the user is

The database knows the caller from the JWT. After sign-in:

```js
const { data: { user } } = await supabase.auth.getUser()   // user.id
```

That `user.id` **is** `public.users.id`. There is no "current user" parameter
anywhere in this API — passing someone else's id does not change what you can
read or write; the policies read ownership from the row.

On first sign-in, create the profile row once:

```js
await supabase.from('users').insert({ id: user.id, email: user.email, full_name: name })
// role defaults to 'patient'; never send role
```

If you create a patient, mirror it immediately:

```js
await supabase.from('patients').insert({ user_id: user.id, full_name: name, date_of_birth: dob })
```

---

## 2. Tables the app may read/write

All of them are RLS-filtered: a normal query returns only rows the signed-in
user is allowed to see, and an insert/update outside their scope simply affects
zero rows (or is rejected with `new row violates row-level security policy`).

| Table | App writes | Notes |
|---|---|---|
| `users` | `full_name`, `phone`, `last_login_at` | `role`, `is_active`, `id`, `email` are refused by a trigger |
| `patients` | profile fields | `user_id` is immutable |
| `caregivers` | create / update `status`, `permission_level` | only the patient, a `full` caregiver, or an admin |
| `medicines` | all clinical fields | `patient_id` immutable |
| `schedules` | `time_of_day`, `days_of_week` (1=Mon…7=Sun), `quantity`, dates | `patient_id` must match the medicine's patient |
| `dose_logs` | `status` (`pending`/`taken`/`skipped`/`missed`), `taken_at`, `notes` | one row per `(schedule_id, scheduled_at)` — use upsert |
| `prescriptions` | record fields, `file_path` | `file_path` must be `<patient_id>/<file>` |
| `health_records` | measurements, `symptoms[]`, `notes` | |

Read-only for everyone: `audit_logs`, `backups`, `backup_snapshots`.
Read-only for non-admins: the entire `users` table except your own row and your
caregivers' names.

### The reminder screen in one query

```js
// today's doses for a patient
const { data } = await supabase
  .from('dose_logs')
  .select('id, scheduled_at, status, medicine:medicines(name, dosage, instructions)')
  .eq('patient_id', patientId)
  .gte('scheduled_at', startOfDay)
  .lte('scheduled_at', endOfDay)
  .order('scheduled_at')
```

### Marking a dose

```js
await supabase.from('dose_logs')
  .upsert({ schedule_id, medicine_id, patient_id, scheduled_at, status: 'taken',
            taken_at: new Date().toISOString(), recorded_by: user.id },
          { onConflict: 'schedule_id,scheduled_at' })
```

The `patient_id` you send must be the patient who owns that schedule — the
trigger rejects a mismatch. `recorded_by` is who actually clicked the button,
which is what the audit log shows.

---

## 3. Functions to call (RPC), admin only

```js
// backup history for the admin screen
const { data: backups } = await supabase.rpc('list_backups', { p_limit: 50 })
// -> id, label, backup_type, status, created_at, file_size_bytes,
//    checksum_sha256, total_rows, table_row_counts, is_restorable

// take a backup now
const { data: id } = await supabase.rpc('create_backup', { p_label: 'before import' })

// prove a backup is intact
const { data: report } = await supabase.rpc('verify_backup', { p_backup_id: id })
// -> { ok: true, tables: {...}, problems: [] }

// restore UI, in two steps
const { data: preview } = await supabase.rpc('restore_backup',
  { p_backup_id: id, p_confirmed: true, p_dry_run: true })   // shows what would happen
const { data: result }  = await supabase.rpc('restore_backup',
  { p_backup_id: id, p_confirmed: true })                    // after the user confirms
// -> { restored: true, safety_backup_id, row_check: {table: {expected, restored}} }
```

The restore screen only ever shows backups with `is_restorable = true`, and the
second call must come from an explicit "Yes, restore" click — the database
refuses an unconfirmed restore even if the UI is bypassed.

`verify_backup` and `list_backups` return nothing for a non-admin (the policies
filter them), so the admin screen should be gated by `users.role = 'admin'` in
the UI as well — not for security, just so users do not see an empty page.

---

## 4. Prescription files

Private Supabase Storage bucket `prescriptions`, object key
`<patient_id>/<filename>`. Access is granted by storage policies using the same
`has_patient_access()` predicate, so a signed-in user can only fetch files for a
patient they are allowed to see.

```js
const { data } = await supabase.storage.from('prescriptions')
  .createSignedUrl(`${patientId}/${file}`, 60)   // 60-second link, never public
```

Store the key in `prescriptions.file_path`, never a public URL.

---

## 5. What the app must never do

- Never call the database with the `service_role` key from the browser or the
  mobile app.
- Never send a `patient_id`, `user_id` or `role` taken from a URL parameter and
  assume it is trusted — it is not, and the database will silently refuse.
- Never build the reminder query by fetching all medicines and filtering in
  JavaScript; the RLS filter is applied for you and returns only what is allowed.
- Never update `audit_logs` or write `backups` rows; both are engine-only.

---

## 6. Changing the schema

1. Change it in `medtrack-db/sql/`, in a new numbered file (`09_...sql`) — never
   by editing the live database from the dashboard, or the two environments will
   drift within a day.
2. Re-run `./tests/run_security_tests.sh` — the RLS suite is the regression test
   for any structural change.
3. Tell Member 3 which columns you need and why, in the group chat, before
   merging. Shared column renames break Member 1's screens too.

Adding a column is safe for backups; renaming one needs the restore code
updated, so renaming is a conversation, not a commit.
