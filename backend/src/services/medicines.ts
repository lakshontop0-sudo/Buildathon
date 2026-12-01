import { randomUUID } from "node:crypto";

import { AppError, notFound } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Actor, DoseLog, Medicine, MedicineTiming, Schedule, ScheduleStatus } from "../types.js";
import type { MedicineCreateInput, MedicineUpdateInput, TimingInput } from "../validation.js";
import { zonedDateTimeToUtc, dateRange, localDateInTz, weekdayInTz } from "../time.js";
import { loadMedicineForActor, loadOwnMedicine } from "./access.js";

const nowIso = () => new Date().toISOString();

export interface ScheduleCloseResult {
  closedScheduleIds: string[];
  cancelledDoseIds: string[];
}

/**
 * Schedule lifecycle.
 *
 * A schedule is versioned rather than mutated: editing the timings closes the
 * current version and opens a new one. Past dose rows keep pointing at the
 * version that produced them, so a change never rewrites history — it only
 * cancels FUTURE doses that have not been confirmed yet.
 */
export class ScheduleService {
  constructor(private readonly db: Db) {}

  async requireActive(medicineId: string): Promise<Schedule> {
    const list = await this.db.listSchedules({ medicineId, status: ["active"] });
    const active = list[0];
    if (!active) throw new AppError("INVALID_STATE", "This medicine has no active schedule");
    return active;
  }

  async closeForMedicine(
    medicineId: string,
    status: Exclude<ScheduleStatus, "active" | "completed">,
    at: Date = new Date(),
  ): Promise<ScheduleCloseResult> {
    const active = await this.db.listSchedules({ medicineId, status: ["active"] });
    const closedScheduleIds: string[] = [];
    const cancelledDoseIds: string[] = [];
    const now = at.toISOString();

    for (const schedule of active) {
      await this.db.updateSchedule(schedule.id, {
        status,
        effectiveTo: now,
      });
      closedScheduleIds.push(schedule.id);

      // Only future, still-unconfirmed doses are cancelled. Anything already
      // recorded (taken/skipped/missed) is history and stays untouched.
      const future = await this.db.listDoses({
        scheduleId: schedule.id,
        status: ["pending"],
        currentOnly: true,
        from: now,
      });
      for (const dose of future) {
        // Stays "current" so the frontend can show why it disappeared, and so the
        // report counts it as cancelled rather than silently losing it.
        await this.db.updateDose(dose.id, { status: "cancelled" });
        cancelledDoseIds.push(dose.id);
      }
    }
    return { closedScheduleIds, cancelledDoseIds };
  }

  async openFor(
    medicine: Medicine,
    createdBy: string,
    version: number,
    at: Date = new Date(),
  ): Promise<Schedule> {
    const schedule: Schedule = {
      id: randomUUID(),
      medicineId: medicine.id,
      patientId: medicine.patientId,
      version,
      status: "active",
      effectiveFrom: at.toISOString(),
      effectiveTo: null,
      createdBy,
      createdAt: at.toISOString(),
    };
    return this.db.insertSchedule(schedule);
  }

  async nextVersion(medicineId: string): Promise<number> {
    const all = await this.db.listSchedules({ medicineId });
    return all.reduce((max, s) => Math.max(max, s.version), 0) + 1;
  }
}

/* ------------------------------------------------------------------------- */
/* Medicine management                                                       */
/* ------------------------------------------------------------------------- */

export interface MedicineDetail {
  medicine: Medicine;
  timings: MedicineTiming[];
  schedule: Schedule | null;
}

export class MedicineService {
  private readonly schedules: ScheduleService;

  constructor(private readonly db: Db) {
    this.schedules = new ScheduleService(db);
  }

  async list(actor: Actor, patientId: string, opts: { includeInactive?: boolean } = {}) {
    if (patientId !== actor.profile.id) {
      const assignment = await this.db.getAssignment(patientId, actor.profile.id);
      if (!assignment || assignment.status !== "active") {
        throw new AppError("FORBIDDEN", "You do not have access to this patient's medicines");
      }
    }
    return this.db.listMedicines(patientId, opts);
  }

  async detail(actor: Actor, medicineId: string): Promise<MedicineDetail> {
    const medicine = await loadMedicineForActor(this.db, actor, medicineId);
    const timings = await this.db.listTimings(medicineId, { activeOnly: true });
    const active = await this.db.listSchedules({ medicineId, status: ["active"] });
    return { medicine, timings, schedule: active[0] ?? null };
  }

  async create(actor: Actor, patientId: string, input: MedicineCreateInput): Promise<MedicineDetail> {
    if (patientId !== actor.profile.id) {
      throw new AppError("FORBIDDEN", "Only the patient can add their own medicines");
    }
    const ts = nowIso();
    const medicine = await this.db.insertMedicine({
      id: randomUUID(),
      patientId,
      name: input.name,
      form: input.form,
      strength: input.strength ?? null,
      instructions: input.instructions ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      stockInitial: input.stockInitial,
      stockUnit: input.stockUnit,
      lowStockThreshold: input.lowStockThreshold,
      refillLeadDays: input.refillLeadDays,
      isActive: true,
      createdBy: actor.profile.id,
      createdAt: ts,
      updatedAt: ts,
    });

    const timings = await this.insertTimings(medicine.id, input.timings);
    const schedule = await this.schedules.openFor(medicine, actor.profile.id, 1);
    return { medicine, timings, schedule };
  }

  async update(actor: Actor, medicineId: string, input: MedicineUpdateInput): Promise<MedicineDetail> {
    const existing = await loadOwnMedicine(this.db, actor, medicineId);

    const patch: Partial<Medicine> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.form !== undefined) patch.form = input.form;
    if (input.strength !== undefined) patch.strength = input.strength ?? null;
    if (input.instructions !== undefined) patch.instructions = input.instructions ?? null;
    if (input.startDate !== undefined) patch.startDate = input.startDate;
    if (input.endDate !== undefined) patch.endDate = input.endDate ?? null;
    if (input.stockUnit !== undefined) patch.stockUnit = input.stockUnit;
    if (input.lowStockThreshold !== undefined) patch.lowStockThreshold = input.lowStockThreshold;
    if (input.refillLeadDays !== undefined) patch.refillLeadDays = input.refillLeadDays;

    const startDate = patch.startDate ?? existing.startDate;
    const endDate = patch.endDate !== undefined ? patch.endDate : existing.endDate;
    if (endDate && endDate < startDate) {
      throw new AppError("VALIDATION_ERROR", "endDate cannot be before startDate");
    }

    const medicine = await this.db.updateMedicine(medicineId, patch);

    let timings: MedicineTiming[];
    if (input.timings) {
      // Version the schedule: old version closed, new one opened.
      await this.schedules.closeForMedicine(medicineId, "superseded");
      await this.db.deactivateTimings(medicineId);
      timings = await this.insertTimings(medicineId, input.timings);
      const version = await this.schedules.nextVersion(medicineId);
      const schedule = await this.schedules.openFor(medicine, actor.profile.id, version);
      return { medicine, timings, schedule };
    }

    timings = await this.db.listTimings(medicineId, { activeOnly: true });
    const active = await this.db.listSchedules({ medicineId, status: ["active"] });
    return { medicine, timings, schedule: active[0] ?? null };
  }

  /** Soft delete: history and dose records are preserved. */
  async remove(actor: Actor, medicineId: string) {
    await loadOwnMedicine(this.db, actor, medicineId);
    const closed = await this.schedules.closeForMedicine(medicineId, "cancelled");
    await this.db.deactivateTimings(medicineId);
    await this.db.updateMedicine(medicineId, { isActive: false });
    return closed;
  }

  private async insertTimings(medicineId: string, timings: TimingInput[]) {
    const rows: MedicineTiming[] = [];
    const seen = new Set<string>();
    for (const t of timings) {
      const key = `${t.timeOfDay}|${[...t.daysOfWeek].sort().join(",")}`;
      if (seen.has(key)) {
        throw new AppError("VALIDATION_ERROR", `Duplicate timing at ${t.timeOfDay}`);
      }
      seen.add(key);
      rows.push(
        await this.db.insertTiming({
          id: randomUUID(),
          medicineId,
          slotLabel: t.slotLabel ?? null,
          timeOfDay: t.timeOfDay,
          daysOfWeek: [...t.daysOfWeek].sort((a, b) => a - b),
          quantity: t.quantity,
          isActive: true,
          createdAt: nowIso(),
        }),
      );
    }
    return rows;
  }
}

/* ------------------------------------------------------------------------- */
/* Dose generation                                                           */
/* ------------------------------------------------------------------------- */

export interface GeneratedDose extends DoseLog {}

/**
 * Materialises scheduled doses for a patient over a date range, in the
 * patient's timezone. Safe to call repeatedly: generation is idempotent on
 * (schedule, timing, scheduledFor).
 */
export async function materializeDoses(
  db: Db,
  patientId: string,
  tz: string,
  fromDateISO: string,
  days: number,
): Promise<GeneratedDose[]> {
  const medicines = await db.listMedicines(patientId, { includeInactive: false });
  const out: GeneratedDose[] = [];

  for (const dateISO of dateRange(fromDateISO, days)) {
    const weekday = weekdayInTz(dateISO, tz);
    for (const medicine of medicines) {
      if (medicine.startDate > dateISO) continue;
      if (medicine.endDate && medicine.endDate < dateISO) continue;

      const schedules = await db.listSchedules({ medicineId: medicine.id, status: ["active"] });
      const schedule = schedules[0];
      if (!schedule) continue;

      // A schedule applies from the day it was created. Earlier doses for the same
      // day are still generated (a medicine added at 09:00 must show the 08:00 dose
      // so it can be marked taken late), but no day before it.
      const firstLocalDate = localDateInTz(new Date(schedule.effectiveFrom), tz);
      if (dateISO < firstLocalDate) continue;

      const timings = await db.listTimings(medicine.id, { activeOnly: true });
      for (const timing of timings) {
        if (!timing.daysOfWeek.includes(weekday)) continue;
        const scheduledFor = zonedDateTimeToUtc(dateISO, timing.timeOfDay, tz).toISOString();

        const atSlot = await db.listDoses({
          patientId,
          from: scheduledFor,
          to: scheduledFor,
          currentOnly: true,
        });
        const existing = atSlot.find((d) => d.timingId === timing.id);
        if (existing) {
          out.push(existing);
          continue;
        }
        const dose: DoseLog = {
          id: randomUUID(),
          scheduleId: schedule.id,
          medicineId: medicine.id,
          patientId,
          timingId: timing.id,
          scheduledFor,
          quantity: timing.quantity,
          status: "pending",
          confirmedBy: null,
          confirmedRole: null,
          confirmedAt: null,
          note: null,
          supersedesId: null,
          isCurrent: true,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        out.push(await db.insertDose(dose));
      }
    }
  }
  return out;
}

export async function getPatientTimezone(db: Db, patientId: string): Promise<string> {
  const profile = await db.getProfile(patientId);
  if (!profile) throw notFound("Patient not found");
  return profile.timezone || "UTC";
}
