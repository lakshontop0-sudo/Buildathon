import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { api, dailyTimings, makeApp, registerUser, type TestApp } from "./helpers.js";

/**
 * End-to-end HTTP flow: authentication -> medicine -> schedule -> dose ->
 * stock -> report -> health records.
 *
 * The clock is frozen (Date only) so "today" is deterministic:
 * 2026-06-15 12:00 UTC, i.e. 08:00 and 09:00 are already due and 20:00 is later.
 */
const NOW = new Date("2026-06-15T12:00:00.000Z");
const TODAY = "2026-06-15";
const START = "2026-06-08";

describe("MEDTRACK API — end to end", () => {
  let app: TestApp;
  let patient: { token: string; id: string };
  let medicineId = "";
  let earlyDoseId = "";

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    app = makeApp();
    patient = await registerUser(app.server, { email: "patient@example.test", fullName: "Test Patient" });
  });

  afterAll(async () => {
    await app.close();
    vi.useRealTimers();
  });

  it("rejects unauthenticated access", async () => {
    const res = await api(app.server, null, "GET", "/api/medicines");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("registers and returns the signed-in profile", async () => {
    const res = await api(app.server, patient.token, "GET", "/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.profile.fullName).toBe("Test Patient");
    expect(res.body.profile.role).toBe("patient");
  });

  it("logs in with the same credentials", async () => {
    const res = await api(app.server, null, "POST", "/api/auth/login", {
      email: "patient@example.test",
      password: "secret12345",
    });
    expect(res.status).toBe(200);
    expect(res.body.session.accessToken).toBeTruthy();
  });

  it("rejects a wrong password without revealing whether the account exists", async () => {
    const res = await api(app.server, null, "POST", "/api/auth/login", {
      email: "patient@example.test",
      password: "wrong-password",
    });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("Invalid email or password");
  });

  it("creates a medicine with three daily timings and an opening stock", async () => {
    const res = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "Metformin",
      form: "tablet",
      strength: "500 mg",
      instructions: "Take with food",
      startDate: START,
      stockInitial: 10,
      stockUnit: "tablet",
      lowStockThreshold: 5,
      refillLeadDays: 3,
      timings: dailyTimings(["08:00", "09:00", "20:00"]),
    });
    expect(res.status).toBe(200);
    expect(res.body.medicine.name).toBe("Metformin");
    expect(res.body.timings).toHaveLength(3);
    expect(res.body.schedule.status).toBe("active");
    expect(res.body.schedule.version).toBe(1);
    medicineId = res.body.medicine.id;
  });

  it("generates today's doses idempotently", async () => {
    const first = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    expect(first.status).toBe(200);
    expect(first.body.doses).toHaveLength(3);
    expect(first.body.doses.every((d: any) => d.status === "pending")).toBe(true);
    expect(first.body.doses[0].scheduledFor).toBe("2026-06-15T08:00:00.000Z");
    expect(first.body.doses[0].medicineName).toBe("Metformin");

    const again = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    expect(again.body.doses.map((d: any) => d.id).sort()).toEqual(
      first.body.doses.map((d: any) => d.id).sort(),
    );
    earlyDoseId = first.body.doses[0].id;
  });

  it("marks a dose as taken and decrements stock once", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${earlyDoseId}/confirm`, {
      status: "taken",
    });
    expect(res.status).toBe(200);
    expect(res.body.dose.status).toBe("taken");
    expect(res.body.dose.confirmedRole).toBe("patient");
    expect(res.body.stockDelta).toBe(-1);
  });

  it("treats a repeated confirmation as a no-op (no double decrement)", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${earlyDoseId}/confirm`, {
      status: "taken",
    });
    expect(res.status).toBe(200);
    expect(res.body.idempotent).toBe(true);
    expect(res.body.stockDelta).toBeNull();

    const stock = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}/stock`);
    expect(stock.body.remaining).toBe(9);
    expect(stock.body.consumed).toBe(1);
  });

  it("refuses to change an already recorded dose through the confirm path", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${earlyDoseId}/confirm`, {
      status: "skipped",
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INVALID_STATE");
  });

  it("corrects a dose append-only and restores the stock", async () => {
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${earlyDoseId}/correct`, {
      status: "skipped",
      reason: "Patient had not taken it yet",
    });
    expect(res.status).toBe(200);
    expect(res.body.dose.status).toBe("skipped");
    expect(res.body.previousDose.status).toBe("superseded");
    expect(res.body.stockDelta).toBe(1);

    const stock = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}/stock`);
    expect(stock.body.remaining).toBe(10);

    const history = await api(app.server, patient.token, "GET", `/api/dose-logs/${earlyDoseId}/history`);
    expect(history.body.history).toHaveLength(2);
    expect(history.body.history[0].status).toBe("superseded");
    expect(history.body.history[1].supersedesId).toBe(history.body.history[0].id);
  });

  it("will not confirm a dose that is not due for another day", async () => {
    const future = await api(app.server, patient.token, "GET", `/api/schedules?date=2026-06-20`);
    const id = future.body.doses[0].id;
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${id}/confirm`, {
      status: "taken",
    });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/not due yet/);
  });

  it("reports one skipped and one unconfirmed dose for today", async () => {
    const res = await api(app.server, patient.token, "GET", `/api/reports?from=${TODAY}&to=${TODAY}`);
    expect(res.status).toBe(200);
    expect(res.body.totals.due).toBe(2); // 08:00 + 09:00; 20:00 is still in the future
    expect(res.body.totals.taken).toBe(0);
    expect(res.body.totals.skipped).toBe(1);
    expect(res.body.totals.unconfirmed).toBe(1);
    expect(res.body.totals.cancelled).toBe(0);
    expect(res.body.totals.adherenceRate).toBe(0);
    expect(res.body.weekly).toHaveLength(1);
    expect(res.body.weekly[0].weekStart).toBe("2026-06-15");
    expect(res.body.byMedicine).toHaveLength(1);
    expect(res.body.byMedicine[0].name).toBe("Metformin");
    expect(res.body.stock[0].remaining).toBe(10);
  });

  it("records a health reading and rejects an implausible value", async () => {
    const created = await api(app.server, patient.token, "POST", "/api/health-records", {
      recordType: "blood_pressure",
      systolic: 128,
      diastolic: 82,
      note: "After breakfast",
    });
    expect(created.status).toBe(200);
    expect(created.body.valueNumeric).toBe(128);
    expect(created.body.valueSecondary).toBe(82);
    expect(created.body.unit).toBe("mmHg");

    const invalid = await api(app.server, patient.token, "POST", "/api/health-records", {
      recordType: "blood_pressure",
      systolic: 900,
      diastolic: 82,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");

    const list = await api(app.server, patient.token, "GET", "/api/health-records?type=blood_pressure");
    expect(list.body.records).toHaveLength(1);
  });

  it("validates medicine input", async () => {
    const res = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "",
      startDate: START,
      timings: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  it("soft-deletes a medicine, cancelling only unconfirmed future doses", async () => {
    const before = await api(app.server, patient.token, "GET", `/api/dose-logs?from=${TODAY}T00:00:00.000Z&to=${TODAY}T23:59:59.999Z`);
    const evening = (before.body.doses as any[]).find((d) => d.scheduledFor === "2026-06-15T20:00:00.000Z")!;
    const recorded = (before.body.doses as any[]).find((d) => d.scheduledFor === "2026-06-15T08:00:00.000Z")!;

    const res = await api(app.server, patient.token, "DELETE", `/api/medicines/${medicineId}`);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.cancelledDoseIds).toContain(evening.id);
    expect(res.body.cancelledDoseIds).not.toContain(recorded.id);

    const detail = await api(app.server, patient.token, "GET", `/api/medicines/${medicineId}`);
    expect(detail.body.medicine.isActive).toBe(false);

    const doses = await api(app.server, patient.token, "GET", `/api/dose-logs?from=${TODAY}T00:00:00.000Z&to=${TODAY}T23:59:59.999Z`);
    const byTime = new Map(doses.body.doses.map((d: any) => [d.scheduledFor, d]));
    expect((byTime.get("2026-06-15T08:00:00.000Z") as any).status).toBe("skipped"); // history preserved
    expect((byTime.get("2026-06-15T20:00:00.000Z") as any).status).toBe("cancelled");
  });
});
