#!/usr/bin/env node
/**
 * Seed fake demo data into a real Supabase project.
 *
 * TEST DATA ONLY — these are invented people, never real patient information.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed.mjs
 *
 * Creates: one patient, one caregiver, an active assignment, two medicines with
 * timings, an opening stock, and today's doses.
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false } });
const PASSWORD = "DemoPass123!";
const today = new Date().toISOString().slice(0, 10);

async function ensureUser(email, fullName, role, timezone) {
  const { data, error } = await sb.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName, role },
  });
  if (error && !/already/i.test(error.message)) throw error;

  let id = data?.user?.id;
  if (!id) {
    const { data: list } = await sb.auth.admin.listUsers();
    id = list?.users?.find((u) => u.email === email)?.id;
  }
  const now = new Date().toISOString();
  await sb.from("profiles").upsert({
    id,
    full_name: fullName,
    role,
    timezone,
    created_at: now,
    updated_at: now,
  });
  console.log(`${role}: ${email} (${id})`);
  return id;
}

const patientId = await ensureUser("demo.patient@example.test", "Demo Patient", "patient", "Asia/Kolkata");
const caregiverId = await ensureUser("demo.caregiver@example.test", "Demo Caregiver", "caregiver", "Asia/Kolkata");

await sb.from("caregiver_assignments").upsert(
  {
    id: randomUUID(),
    patient_id: patientId,
    caregiver_id: caregiverId,
    relationship: "son",
    can_confirm: true,
    status: "active",
  },
  { onConflict: "patient_id,caregiver_id" },
);

async function addMedicine(name, strength, stock, timings) {
  const { data: med, error } = await sb
    .from("medicines")
    .insert({
      patient_id: patientId,
      name,
      form: "tablet",
      strength,
      instructions: "Take with water",
      start_date: today,
      stock_initial: stock,
      stock_unit: "tablet",
      low_stock_threshold: 8,
      refill_lead_days: 3,
      created_by: patientId,
    })
    .select()
    .single();
  if (error) throw error;

  for (const t of timings) {
    const { error: tErr } = await sb.from("medicine_timings").insert({
      medicine_id: med.id,
      slot_label: t.label,
      time_of_day: t.time,
      days_of_week: [0, 1, 2, 3, 4, 5, 6],
      quantity: 1,
    });
    if (tErr) throw tErr;
  }

  const { error: sErr } = await sb.from("schedules").insert({
    medicine_id: med.id,
    patient_id: patientId,
    version: 1,
    status: "active",
    created_by: patientId,
  });
  if (sErr) throw sErr;
  console.log(`medicine: ${name} (${med.id})`);
}

await addMedicine("Metformin", "500 mg", 30, [
  { label: "Morning", time: "08:00" },
  { label: "Night", time: "20:00" },
]);
await addMedicine("Amlodipine", "5 mg", 15, [{ label: "Morning", time: "08:00" }]);

console.log(`\nDone. Sign in with demo.patient@example.test / ${PASSWORD}`);
console.log("Open the app once to generate today's doses, or call POST /internal/reminders/sweep.");
