import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { api, dailyTimings, makeApp, registerUser, type TestApp } from "./helpers.js";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const TODAY = "2026-06-15";

/**
 * Caregiver access rules: an assignment is required for EVERY read and write,
 * and it is checked on the server, not in the client.
 */
describe("caregiver access control", () => {
  let app: TestApp;
  let patient: { token: string; id: string };
  let caregiver: { token: string; id: string };
  let strangerDoseId = "";
  let patientDoseId = "";

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    app = makeApp();
    patient = await registerUser(app.server, { email: "person@example.test", fullName: "Asha" });
    caregiver = await registerUser(app.server, {
      email: "carer@example.test",
      fullName: "Ravi",
      role: "caregiver",
    });
  });

  afterAll(async () => {
    await app.close();
    vi.useRealTimers();
  });

  it("sets up a medicine and today's dose", async () => {
    const created = await api(app.server, patient.token, "POST", "/api/medicines", {
      name: "Insulin",
      startDate: "2026-06-01",
      stockInitial: 5,
      timings: dailyTimings(["08:00"]),
    });
    expect(created.status).toBe(200);

    const day = await api(app.server, patient.token, "GET", `/api/schedules?date=${TODAY}`);
    expect(day.body.doses).toHaveLength(1);
    patientDoseId = day.body.doses[0].id;
  });

  it("shows no patients before an assignment exists", async () => {
    const res = await api(app.server, caregiver.token, "GET", "/api/caregiver/patients");
    expect(res.status).toBe(200);
    expect(res.body.patients).toEqual([]);
  });

  it("blocks a caregiver from an unassigned patient", async () => {
    const confirm = await api(app.server, caregiver.token, "POST", `/api/caregiver/doses/${patientDoseId}/confirm`, {
      status: "taken",
    });
    expect(confirm.status).toBe(403);

    const schedule = await api(app.server, caregiver.token, "GET", `/api/caregiver/patients/${patient.id}/schedule?date=${TODAY}`);
    expect(schedule.status).toBe(403);

    const report = await api(app.server, caregiver.token, "GET", `/api/reports?patientId=${patient.id}`);
    expect(report.status).toBe(403);
  });

  it("lists the patient once the assignment is created", async () => {
    const assign = await api(app.server, patient.token, "POST", "/api/caregiver/assignments", {
      caregiverId: caregiver.id,
      caregiverEmail: "carer@example.test",
      relationship: "son",
      canConfirm: true,
    });
    expect(assign.status).toBe(200);
    expect(assign.body.patientId).toBe(patient.id);

    const res = await api(app.server, caregiver.token, "GET", "/api/caregiver/patients");
    expect(res.body.patients).toHaveLength(1);
    expect(res.body.patients[0].patient.fullName).toBe("Asha");
    expect(res.body.patients[0].relationship).toBe("son");
  });

  it("lets the caregiver see the schedule and confirm a dose", async () => {
    const schedule = await api(app.server, caregiver.token, "GET", `/api/caregiver/patients/${patient.id}/schedule?date=${TODAY}`);
    expect(schedule.status).toBe(200);
    expect(schedule.body.doses).toHaveLength(1);

    const confirm = await api(app.server, caregiver.token, "POST", `/api/caregiver/doses/${patientDoseId}/confirm`, {
      status: "taken",
      note: "Taken in front of me",
    });
    expect(confirm.status).toBe(200);
    expect(confirm.body.dose.confirmedBy).toBe(caregiver.id);
    expect(confirm.body.dose.confirmedRole).toBe("caregiver");

    const activity = await api(app.server, caregiver.token, "GET", "/api/caregiver/activity");
    expect(activity.body.activity).toHaveLength(1);
    expect(activity.body.activity[0].type).toBe("dose_confirmation");
    expect(activity.body.activity[0].status).toBe("taken");
  });

  it("revokes access without deleting the assignment record", async () => {
    const list = app.db.assignments;
    const assignment = [...list.values()][0]!;
    const revoke = await api(app.server, patient.token, "DELETE", `/api/caregiver/assignments/${assignment.id}`);
    expect(revoke.status).toBe(200);
    expect(revoke.body.status).toBe("revoked");

    const patients = await api(app.server, caregiver.token, "GET", "/api/caregiver/patients");
    expect(patients.body.patients).toEqual([]);

    const schedule = await api(app.server, caregiver.token, "GET", `/api/caregiver/patients/${patient.id}/schedule?date=${TODAY}`);
    expect(schedule.status).toBe(403);
  });

  it("does not let one patient read another patient's medicine", async () => {
    const other = await registerUser(app.server, { email: "other@example.test", fullName: "Other" });
    const created = await api(app.server, other.token, "POST", "/api/medicines", {
      name: "Other med",
      startDate: "2026-06-01",
      stockInitial: 1,
      timings: dailyTimings(["08:00"]),
    });
    expect(created.status).toBe(200);

    const res = await api(app.server, patient.token, "GET", `/api/medicines/${created.body.medicine.id}`);
    expect(res.status).toBe(403);

    const list = await api(app.server, patient.token, "GET", `/api/medicines?patientId=${other.id}`);
    expect(list.status).toBe(403);
    void strangerDoseId;
  });
});
