import { randomUUID } from "node:crypto";

import { AppError, notFound } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Actor, DoseLog, DoseStatus, Medicine } from "../types.js";
import { addDays, localDateInTz, minutesBetween, zonedDateTimeToUtc } from "../time.js";
import type { DoseCorrectInput, DoseConfirmInput } from "../validation.js";
import { assertCanConfirm, assertPatientAccess } from "./access.js";
import { getPatientTimezone, materializeDoses } from "./medicines.js";

const nowIso = () => new Date().toISOString();

export interface DoseView extends DoseLog {
  medicineName: string;
  medicineUnit: string;
  slotLabel: string | null;
  /** Calendar date of the dose in the patient's timezone. */
  localDate: string;
  /** True when the dose is past due and still unconfirmed. */
  isOverdue: boolean;
}

export interface ConfirmResult {
  dose: DoseLog;
  /** null when no stock movement was needed (skipped, or an idempotent repeat). */
  stockDelta: number | null;
  idempotent: boolean;
}

export interface CorrectionResult {
  dose: DoseLog;
  previousDose: DoseLog;
  stockDelta: number;
}

export class DoseService {
  constructor(private readonly db: Db) {}

  /** Today's (or a range of days') schedule for a patient, doses materialised on read. */
  async dayView(actor: Actor, patientId: string, dateISO: string, days = 1): Promise<DoseView[]> {
    await assertPatientAccess(this.db, actor, patientId);
    const tz = await getPatientTimezone(this.db, patientId);
    await materializeDoses(this.db, patientId, tz, dateISO, days);

    const from = zonedDateTimeToUtc(dateISO, "00:00", tz).toISOString();
    const to = zonedDateTimeToUtc(addDays(dateISO, days), "00:00", tz).toISOString();

    const doses = await this.db.listDoses({ patientId, from, to, currentOnly: true });
    return this.decorate(doses, tz);
  }

  async list(
    actor: Actor,
    patientId: string,
    q: { from?: string; to?: string; status?: string[]; medicineId?: string },
  ): Promise<DoseView[]> {
    await assertPatientAccess(this.db, actor, patientId);
    const tz = await getPatientTimezone(this.db, patientId);
    const doses = await this.db.listDoses({
      patientId,
      from: q.from,
      to: q.to,
      medicineId: q.medicineId,
      status: q.status as DoseStatus[] | undefined,
      currentOnly: true,
      limit: 500,
    });
    return this.decorate(doses, tz);
  }

  /** Full history of one dose slot, including superseded rows. */
  async history(actor: Actor, doseId: string): Promise<DoseLog[]> {
    const dose = await this.db.getDose(doseId);
    if (!dose) throw notFound("Dose not found");
    await assertPatientAccess(this.db, actor, dose.patientId);
    const rows = await this.db.listDoses({
      medicineId: dose.medicineId,
      from: dose.scheduledFor,
      to: dose.scheduledFor,
    });
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /**
   * Mark as Taken or Skipped.
   *
   * Idempotent: repeating the same confirmation returns the stored row and
   * writes no stock movement, so a retried request can never decrement twice.
   */
  async confirm(actor: Actor, doseId: string, input: DoseConfirmInput): Promise<ConfirmResult> {
    const dose = await this.db.getDose(doseId);
    if (!dose) throw notFound("Dose not found");
    await assertCanConfirm(this.db, actor, dose.patientId);
    if (!dose.isCurrent || dose.status === "superseded" || dose.status === "cancelled") {
      throw new AppError("STALE_DOSE", "This dose was replaced or cancelled; use the current row");
    }
    if (dose.status === "taken" || dose.status === "skipped") {
      if (dose.status === input.status) {
        return { dose, stockDelta: null, idempotent: true };
      }
      throw new AppError(
        "INVALID_STATE",
        "This dose is already recorded. Use the correction endpoint to change it.",
      );
    }
    if (dose.scheduledFor > new Date(Date.now() + 12 * 60 * 60_000).toISOString()) {
      throw new AppError("INVALID_STATE", "This dose is not due yet");
    }

    const quantity = input.quantity ?? dose.quantity;

    // Atomic path: the SQL function commits the status change and the stock
    // movement together. Falls back to separate statements for the in-memory store.
    if (this.db.rpcConfirmDose) {
      const confirmed = await this.db.rpcConfirmDose({
        doseId: dose.id,
        status: input.status,
        actorId: actor.profile.id,
        note: input.note ?? null,
        quantity,
      });
      return {
        dose: confirmed,
        stockDelta: input.status === "taken" ? -quantity : null,
        idempotent: false,
      };
    }

    const updated = await this.db.updateDose(dose.id, {
      status: input.status,
      quantity,
      confirmedBy: actor.profile.id,
      confirmedRole: actor.profile.id === dose.patientId ? "patient" : "caregiver",
      confirmedAt: nowIso(),
      note: input.note ?? dose.note,
    });

    let stockDelta: number | null = null;
    if (input.status === "taken") {
      const entry = await this.db.appendLedger({
        medicineId: dose.medicineId,
        doseLogId: dose.id,
        delta: -quantity,
        reason: "dose_taken",
        createdBy: actor.profile.id,
      });
      stockDelta = entry ? entry.delta : null; // null = already recorded
    }
    return { dose: updated, stockDelta, idempotent: false };
  }

  /**
   * Correct a dose that was recorded wrongly. Append-only: the previous row is
   * superseded, never overwritten, and stock moves by the DIFFERENCE only.
   */
  async correct(actor: Actor, doseId: string, input: DoseCorrectInput): Promise<CorrectionResult> {
    const old = await this.db.getDose(doseId);
    if (!old) throw notFound("Dose not found");
    await assertCanConfirm(this.db, actor, old.patientId);
    if (!old.isCurrent) {
      throw new AppError("STALE_DOSE", "This dose was already corrected; open the latest row");
    }
    if (old.status !== "taken" && old.status !== "skipped" && old.status !== "missed") {
      throw new AppError(
        "INVALID_STATE",
        "Only a recorded dose (taken, skipped or missed) can be corrected",
      );
    }

    const quantity = input.quantity ?? old.quantity;
    const ts = nowIso();

    if (this.db.rpcCorrectDose) {
      const corrected = await this.db.rpcCorrectDose({
        doseId: old.id,
        status: input.status,
        reason: input.reason,
        actorId: actor.profile.id,
        quantity,
      });
      const previous = (await this.db.getDose(old.id)) ?? old;
      const consumedBeforeRpc = old.status === "taken" ? old.quantity : 0;
      const consumedAfterRpc = input.status === "taken" ? quantity : 0;
      return { dose: corrected, previousDose: previous, stockDelta: consumedBeforeRpc - consumedAfterRpc };
    }

    // Retire the previous row BEFORE inserting its replacement, so the
    // "one current row per slot" rule holds at every point in time.
    const previous = await this.db.updateDose(old.id, { isCurrent: false, status: "superseded" });

    const next = await this.db.insertDose({
      id: randomUUID(),
      scheduleId: old.scheduleId,
      medicineId: old.medicineId,
      patientId: old.patientId,
      timingId: old.timingId,
      scheduledFor: old.scheduledFor,
      quantity,
      status: input.status,
      confirmedBy: actor.profile.id,
      confirmedRole: actor.profile.id === old.patientId ? "patient" : "caregiver",
      confirmedAt: ts,
      note: input.reason,
      supersedesId: old.id,
      isCurrent: true,
      createdAt: ts,
      updatedAt: ts,
    });

    const consumedBefore = old.status === "taken" ? old.quantity : 0;
    const consumedAfter = input.status === "taken" ? quantity : 0;
    const stockDelta = consumedBefore - consumedAfter;

    if (stockDelta !== 0) {
      await this.db.appendLedger({
        medicineId: old.medicineId,
        doseLogId: next.id,
        delta: stockDelta,
        reason: "dose_correction",
        note: input.reason,
        createdBy: actor.profile.id,
      });
    }
    return { dose: next, previousDose: previous, stockDelta };
  }

  /** Auto-mark doses that are past due and still unconfirmed as missed. */
  async markOverdueAsMissed(
    patientId: string,
    now: Date = new Date(),
    graceMinutes = 120,
  ): Promise<DoseLog[]> {
    const cutoff = new Date(now.getTime() - graceMinutes * 60_000).toISOString();
    const overdue = await this.db.listDoses({
      patientId,
      status: ["pending"],
      currentOnly: true,
      to: cutoff,
    });
    const marked: DoseLog[] = [];
    for (const dose of overdue) {
      marked.push(
        await this.db.updateDose(dose.id, {
          status: "missed",
          confirmedRole: "system",
          confirmedAt: now.toISOString(),
          note: dose.note ?? "Marked missed automatically (no confirmation received)",
        }),
      );
    }
    return marked;
  }

  private async decorate(doses: DoseLog[], tz: string): Promise<DoseView[]> {
    const medicineCache = new Map<string, Medicine | null>();
    const timingCache = new Map<string, string | null>();
    const out: DoseView[] = [];
    const now = new Date();

    for (const dose of doses) {
      let medicine = medicineCache.get(dose.medicineId);
      if (medicine === undefined) {
        medicine = await this.db.getMedicine(dose.medicineId);
        medicineCache.set(dose.medicineId, medicine);
      }
      let slotLabel = timingCache.get(dose.timingId);
      if (slotLabel === undefined) {
        const timings = await this.db.listTimings(dose.medicineId);
        const timing = timings.find((t) => t.id === dose.timingId);
        slotLabel = timing?.slotLabel ?? null;
        timingCache.set(dose.timingId, slotLabel);
      }
      out.push({
        ...dose,
        medicineName: medicine?.name ?? "Unknown medicine",
        medicineUnit: medicine?.stockUnit ?? "unit",
        slotLabel,
        isOverdue: dose.status === "pending" && minutesBetween(dose.scheduledFor, now) > 0,
        localDate: localDateInTz(new Date(dose.scheduledFor), tz),
      });
    }
    return out;
  }
}
