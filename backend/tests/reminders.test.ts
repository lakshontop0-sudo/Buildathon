import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { api, dailyTimings, makeApp, registerUser, type TestApp } from "./helpers.js";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const TODAY = "2026-06-15";

describe("reminder sweep and caregiver escalation", () => {
  let app: TestApp;
  let patient: { token: string; id: string };
  let caregiver: { token: string; id: string };
  let medicineId = "";

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    app = makeApp();
    patient = await registerUser(app.server, { email: "sweep@example.test" });
    caregiver = await registerUser(app.server, { email: "sweepcarer@example.test", role: "caregiver" });

    const created = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "Levothyroxine",
      startDate: "2026-06-01",
      stockInitial: 10,
      lowStockThreshold: 15,
      refillLeadDays: 3,
      timings: dailyTimings(["08:00"]),
    });
    medicineId = created.body.medicine.id;

    await api(app.server, patient.token, "POST", "/api/caregiver/assignments", {
      caregiverId: caregiver.id,
      caregiverEmail: "sweepcarer@example.test",
      relationship: "daughter",
    });

    // Materialise today's dose.
    await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
  });

  afterAll(async () => {
    await app.close();
    vi.useRealTimers();
  });

  it("refuses the sweep without the shared token", async () => {
    const res = await app.server.inject({ method: "POST", url: "/internal/reminders/sweep" });
    expect(res.statusCode).toBe(401);
  });

  it("marks the overdue dose missed and escalates it to the caregiver", async () => {
    const res = await app.server.inject({
      method: "POST",
      url: "/internal/reminders/sweep",
      headers: { "x-sweep-token": "test-sweep-token" },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.markedMissed).toBe(1);
    expect(body.notificationsCreated).toBe(1);
    expect(body.escalations).toHaveLength(1);
    expect(body.escalations[0].caregiverIds).toEqual([caregiver.id]);
    expect(body.escalations[0].minutesOverdue).toBe(240);

    const doses = await api(app.server, patient.token, "GET", `/api/dose-logs?from=${TODAY}T00:00:00.000Z&to=${TODAY}T23:59:59.999Z`);
    expect(doses.body.doses[0].status).toBe("missed");
    expect(doses.body.doses[0].confirmedRole).toBe("system");
  });

  it("is idempotent — a second sweep creates no duplicate escalation", async () => {
    const res = await app.server.inject({
      method: "POST",
      url: "/internal/reminders/sweep",
      headers: { "x-sweep-token": "test-sweep-token" },
    });
    const body = res.json();
    expect(body.markedMissed).toBe(0);
    expect(body.notificationsCreated).toBe(0);
    expect(app.db.notifications).toHaveLength(1);
  });

  it("shows the escalation in the caregiver's activity history", async () => {
    const res = await api(app.server, caregiver.token, "GET", "/api/caregiver/activity");
    expect(res.status).toBe(200);
    expect(res.body.activity.some((a: any) => a.type === "escalation")).toBe(true);
  });

  it("does not consume stock for a missed dose", async () => {
    const stock = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}/stock`);
    expect(stock.body.remaining).toBe(10);
    expect(stock.body.consumed).toBe(0);
  });

  it("exposes the escalation rule and lets the patient change it", async () => {
    const get = await api(app.server, patient.token, "GET", "/api/reminders/rules");
    expect(get.body.overdueAfterMinutes).toBe(60);

    const put = await api(app.server, patient.token, "PUT", "/api/reminders/rules", {
      overdueAfterMinutes: 30,
      escalateAfterMinutes: 45,
      enabled: true,
    });
    expect(put.status).toBe(200);
    expect(put.body.escalateAfterMinutes).toBe(45);
  });

  it("returns upcoming doses with their local date", async () => {
    const res = await api(app.server, patient.token, "GET", "/api/reminders/upcoming?withinMinutes=1440");
    expect(res.status).toBe(200);
    // Tomorrow's 08:00 dose is the next pending one.
    expect(res.body.doses.length).toBeGreaterThan(0);
    expect(res.body.doses.every((d: any) => d.status === "pending")).toBe(true);
  });
});

describe("stock management", () => {
  let app: TestApp;
  let patient: { token: string; id: string };
  let medicineId = "";

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    app = makeApp();
    patient = await registerUser(app.server, { email: "stock@example.test" });

    const created = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "Metoprolol",
      startDate: "2026-06-01",
      stockInitial: 10,
      stockUnit: "tablet",
      lowStockThreshold: 8,
      refillLeadDays: 2,
      timings: dailyTimings(["08:00"], 1),
    });
    medicineId = created.body.medicine.id;
  });

  afterAll(async () => {
    await app.close();
    vi.useRealTimers();
  });

  it("estimates remaining supply from the active timings", async () => {
    const res = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}/stock`);
    expect(res.status).toBe(200);
    expect(res.body.dailyUsage).toBe(1);
    expect(res.body.daysRemaining).toBe(10);
    expect(res.body.refillBy).toBe("2026-06-23"); // 10 days - 2 days lead
    expect(res.body.isLowStock).toBe(false);
    expect(res.body.refillReminder).toBe(false);
  });

  it("adds a refill through the ledger", async () => {
    const refill = await api(app.server, patient.token, "POST", `/api/medicines/${medicineId}/refill`, {
      quantity: 20,
      note: "Pharmacy pickup",
    });
    expect(refill.status).toBe(200);
    expect(refill.body.remaining).toBe(30);
    expect(refill.body.added).toBe(20);
  });

  it("rejects an adjustment below zero", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/medicines/${medicineId}/stock-adjust`, {
      delta: -100,
      note: "Count correction",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("accepts a valid adjustment and keeps the ledger as the source of truth", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/medicines/${medicineId}/stock-adjust`, {
      delta: -5,
      note: "Dropped five tablets",
    });
    expect(res.status).toBe(200);
    expect(res.body.remaining).toBe(25);

    const ledger = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}/ledger`);
    expect(ledger.body.entries).toHaveLength(2);
    expect(ledger.body.entries.map((e: any) => e.reason).sort()).toEqual(["adjustment", "refill"]);
  });

  it("flags low stock once remaining drops under the threshold", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/medicines/${medicineId}/stock-adjust`, {
      delta: -20,
      note: "Recount",
    });
    expect(res.body.remaining).toBe(5);
    expect(res.body.isLowStock).toBe(true);
    expect(res.body.refillReminder).toBe(true);

    const alerts = await api(app.server, patient.token, "GET", "/api/reports/refill-alerts");
    expect(alerts.body.alerts).toHaveLength(1);
  });
});
