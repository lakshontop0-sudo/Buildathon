import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { api, dailyTimings, makeApp, registerUser, type TestApp } from "./helpers.js";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const TODAY = "2026-06-15";

/**
 * Schedule changes must never corrupt history:
 *  - the old schedule version is closed, a new one opened
 *  - recorded doses keep pointing at the version that produced them
 *  - only unconfirmed future doses are cancelled
 */
describe("schedule versioning", () => {
  let app: TestApp;
  let patient: { token: string; id: string };
  let medicineId = "";

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    app = makeApp();
    patient = await registerUser(app.server, { email: "sched@example.test" });
  });

  afterAll(async () => {
    await app.close();
    vi.useRealTimers();
  });

  it("creates the medicine and today's doses", async () => {
    const created = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "Amlodipine",
      startDate: "2026-06-01",
      stockInitial: 30,
      timings: dailyTimings(["08:00", "09:00", "20:00"]),
    });
    expect(created.status).toBe(200);
    medicineId = created.body.medicine.id;

    const day = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    expect(day.body.doses).toHaveLength(3);
  });

  it("records the 08:00 dose before the schedule changes", async () => {
    const day = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    const eight = day.body.doses.find((d: any) => d.scheduledFor === "2026-06-15T08:00:00.000Z");
    const res = await api(app.server, patient.token, "POST", `/api/dose-logs/${eight.id}/confirm`, {
      status: "taken",
    });
    expect(res.status).toBe(200);
  });

  it("opens a new schedule version when the timings change", async () => {
    const res = await api(app.server, patient.token, "PUT", `/api/medicines/${medicineId}`, {
      timings: dailyTimings(["12:00", "21:00"], 2),
    });
    expect(res.status).toBe(200);
    expect(res.body.schedule.version).toBe(2);
    expect(res.body.schedule.status).toBe("active");

    const schedules = await app.db.listSchedules({ medicineId });
    const v1 = schedules.find((s) => s.version === 1)!;
    expect(v1.status).toBe("superseded");
    expect(v1.effectiveTo).not.toBeNull();
  });

  it("keeps the recorded dose and cancels only the unconfirmed ones", async () => {
    const day = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    const byTime = new Map(day.body.doses.map((d: any) => [d.scheduledFor, d]));

    expect((byTime.get("2026-06-15T08:00:00.000Z") as any).status).toBe("taken"); // history intact
    // 09:00 was already past when the change happened: it stays as an unconfirmed
    // record instead of being erased (a schedule edit must not hide a missed dose).
    expect((byTime.get("2026-06-15T09:00:00.000Z") as any).status).toBe("pending");
    // 20:00 had not happened yet, so it is cancelled rather than left as a false miss.
    expect((byTime.get("2026-06-15T20:00:00.000Z") as any).status).toBe("cancelled");

    // The new version's doses exist for today, with the new quantity.
    const noon = byTime.get("2026-06-15T12:00:00.000Z") as any;
    expect(noon).toBeDefined();
    expect(noon.quantity).toBe(2);
    expect(noon.status).toBe("pending");
  });

  it("counts cancelled doses separately in the report, not as missed", async () => {
    const res = await api(app.server, patient.token, "GET", `/api/reports?from=${TODAY}&to=${TODAY}`);
    expect(res.status).toBe(200);
    expect(res.body.totals.taken).toBe(1);
    expect(res.body.totals.cancelled).toBe(1); // the 20:00 slot only
    expect(res.body.totals.missed).toBe(0);
    // due: 08:00 taken, 09:00 still unconfirmed, 12:00 due now and unconfirmed.
    // 21:00 is still in the future so it is excluded from the denominator.
    expect(res.body.totals.due).toBe(3);
    expect(res.body.totals.unconfirmed).toBe(2);
    expect(res.body.totals.adherenceRate).toBe(33.3);
  });
});
