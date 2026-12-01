#!/usr/bin/env node
/**
 * Seeds a fictional demo account into the MEDTRACK API so reviewers see a
 * populated dashboard instead of an empty one.
 *
 *   node scripts/seed-demo.mjs            # against http://localhost:4000
 *   API=http://localhost:4000 node scripts/seed-demo.mjs
 *
 * Everything it creates is fictional ("Asha Rao", invented medicines), and it
 * only uses the public API — no database access, no service keys.
 * Safe to run twice: it reuses the account if it already exists.
 */
const API = (process.env.API || "http://localhost:4000").replace(/\/+$/, "");
const EMAIL = process.env.DEMO_EMAIL || "asha@example.com";
const PASSWORD = process.env.DEMO_PASSWORD || "password123";

async function call(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

const MEDICINES = [
  {
    name: "Metformin", form: "tablet", strength: "500 mg",
    instructions: "Take with food. Avoid skipping the evening dose.",
    stockInitial: 60, stockUnit: "tablet", lowStockThreshold: 12, refillLeadDays: 4,
    timings: [
      { slotLabel: "Morning", timeOfDay: "08:00", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], quantity: 1 },
      { slotLabel: "Night", timeOfDay: "20:00", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], quantity: 1 },
    ],
  },
  {
    name: "Amlodipine", form: "tablet", strength: "5 mg",
    instructions: "Take in the morning with water.",
    stockInitial: 30, stockUnit: "tablet", lowStockThreshold: 8, refillLeadDays: 3,
    timings: [{ slotLabel: "Morning", timeOfDay: "08:30", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], quantity: 1 }],
  },
  {
    name: "Atorvastatin", form: "tablet", strength: "20 mg",
    instructions: "Take before bed.",
    stockInitial: 6, stockUnit: "tablet", lowStockThreshold: 10, refillLeadDays: 5,
    timings: [{ slotLabel: "Night", timeOfDay: "21:30", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], quantity: 1 }],
  },
  {
    name: "Vitamin D3", form: "capsule", strength: "1000 IU",
    instructions: "Once a week, with the largest meal of the day.",
    stockInitial: 20, stockUnit: "capsule", lowStockThreshold: 4, refillLeadDays: 7,
    timings: [{ slotLabel: "Weekly", timeOfDay: "13:00", daysOfWeek: [0], quantity: 1 }],
  },
];

const HEALTH = [
  { recordType: "blood_pressure", systolic: 128, diastolic: 82, note: "After breakfast, seated." },
  { recordType: "blood_glucose", value: 142, unit: "mg/dL", note: "Two hours after lunch." },
  { recordType: "heart_rate", value: 74 },
  { recordType: "body_temperature", value: 36.7, unit: "C" },
  { recordType: "weight", value: 68.4, unit: "kg" },
  { recordType: "symptom", severity: 2, note: "Mild headache in the afternoon." },
];

async function main() {
  console.log(`Seeding demo account against ${API}`);

  let session;
  try {
    const reg = await call("/api/auth/register", {
      method: "POST",
      body: { email: EMAIL, password: PASSWORD, fullName: "Asha Rao", role: "patient", timezone: "Asia/Kolkata" },
    });
    session = reg.session;
    if (!session) {
      console.log("· account created but email confirmation is required — sign in manually once confirmed");
      return;
    }
    console.log("· account created");
  } catch (err) {
    if (err.status === 409 || /already|exists/i.test(err.message)) {
      const login = await call("/api/auth/login", { method: "POST", body: { email: EMAIL, password: PASSWORD } });
      session = login.session;
      console.log("· account already existed, signed in");
    } else {
      throw err;
    }
  }
  const token = session.accessToken;

  const existing = await call("/api/medicines?includeInactive=true", { token });
  if (existing.medicines.length > 0) {
    console.log(`· ${existing.medicines.length} medicines already present — not adding duplicates`);
  } else {
    for (const m of MEDICINES) {
      // endDate is omitted rather than null: the API rejects an explicit null.
      await call("/api/medicines", {
        method: "POST", token,
        body: { ...m, startDate: iso(addDays(-21)) },
      });
      console.log(`· medicine: ${m.name}`);
    }
  }

  // Record history for the last 14 days so adherence is not an empty chart.
  let taken = 0, skipped = 0;
  for (let day = -14; day <= 0; day++) {
    const date = iso(addDays(day));
    const { doses } = await call(`/api/schedules?date=${date}`, { token });
    for (const d of doses) {
      if (d.status !== "pending") continue;
      const isPast = new Date(d.scheduledFor) < new Date();
      if (!isPast) continue;
      // deterministic "human" pattern: mostly taken, a few skipped
      const roll = (d.medicineName.length + day + d.slotLabel.length) % 11;
      const status = roll === 3 ? "skipped" : "taken";
      try {
        await call(`/api/dose-logs/${d.id}/confirm`, { method: "POST", token, body: { status } });
        if (status === "taken") taken++; else skipped++;
      } catch (err) {
        if (err.status !== 422 && err.status !== 409) throw err;
      }
    }
  }
  console.log(`· dose history: ${taken} taken, ${skipped} skipped`);

  const { records } = await call("/api/health-records?limit=1", { token });
  if (records.length === 0) {
    for (const h of HEALTH) {
      await call("/api/health-records", { method: "POST", token, body: h });
    }
    console.log(`· health records: ${HEALTH.length}`);
  } else {
    console.log("· health records already present");
  }

  const report = await call("/api/reports", { token });
  console.log(`\nDone. Adherence over the last 7 days: ${report.totals.adherenceRate ?? "n/a"}%`);
  console.log(`Sign in with ${EMAIL} / ${PASSWORD}`);
}

main().catch((err) => {
  console.error("seed failed:", err.message);
  process.exit(1);
});
