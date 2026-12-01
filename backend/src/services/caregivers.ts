import { randomUUID } from "node:crypto";

import { AppError, notFound } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Actor, CaregiverAssignment, DoseLog, Profile } from "../types.js";
import { localDateInTz } from "../time.js";
import { assertPatientAccess } from "./access.js";
import { DoseService, type DoseView } from "./doses.js";
import { getPatientTimezone, materializeDoses } from "./medicines.js";

export interface PatientSummary {
  patient: Pick<Profile, "id" | "fullName" | "timezone">;
  relationship: string | null;
  canConfirm: boolean;
  assignedAt: string;
}

export interface ActivityEntry {
  type: "dose_confirmation" | "escalation";
  at: string;
  patientId: string;
  doseLogId: string | null;
  medicineName: string | null;
  status: string;
  note: string | null;
}

/**
 * Caregivers.
 *
 * Every method re-checks the assignment server-side; a caregiver can never read
 * or write a patient they are not actively assigned to, no matter what id the
 * frontend sends.
 */
export class CaregiverService {
  private readonly doses: DoseService;

  constructor(private readonly db: Db) {
    this.doses = new DoseService(db);
  }

  async patients(actor: Actor): Promise<PatientSummary[]> {
    if (actor.profile.role !== "caregiver" && actor.profile.role !== "admin") {
      return [];
    }
    const assignments = await this.db.listAssignments({
      caregiverId: actor.profile.id,
      activeOnly: true,
    });
    const out: PatientSummary[] = [];
    for (const a of assignments) {
      const patient = await this.db.getProfile(a.patientId);
      if (!patient) continue;
      out.push({
        patient: { id: patient.id, fullName: patient.fullName, timezone: patient.timezone },
        relationship: a.relationship,
        canConfirm: a.canConfirm,
        assignedAt: a.createdAt,
      });
    }
    return out;
  }

  async patientSchedule(
    actor: Actor,
    patientId: string,
    dateISO: string,
    days = 1,
  ): Promise<DoseView[]> {
    return this.doses.dayView(actor, patientId, dateISO, days);
  }

  async patientDoses(
    actor: Actor,
    patientId: string,
    q: { from?: string; to?: string },
  ): Promise<DoseView[]> {
    return this.doses.list(actor, patientId, q);
  }

  async confirm(
    actor: Actor,
    doseId: string,
    input: { status: "taken" | "skipped"; note?: string },
  ) {
    return this.doses.confirm(actor, doseId, input);
  }

  async correct(actor: Actor, doseId: string, input: { status: "taken" | "skipped"; reason: string }) {
    return this.doses.correct(actor, doseId, input);
  }

  /** Caregiver activity history: what they confirmed, and what they were alerted about. */
  async activity(actor: Actor, opts: { patientId?: string; from?: string; to?: string; limit?: number }) {
    const assignments = await this.db.listAssignments({
      caregiverId: actor.profile.id,
      activeOnly: true,
    });
    let patientIds = assignments.map((a) => a.patientId);
    if (opts.patientId) {
      if (!patientIds.includes(opts.patientId)) {
        throw new AppError("FORBIDDEN", "You are not assigned to this patient");
      }
      patientIds = [opts.patientId];
    }

    const entries: ActivityEntry[] = [];
    for (const patientId of patientIds) {
      const doses = await this.db.listDoses({
        patientId,
        from: opts.from,
        to: opts.to,
        limit: 500,
      });
      for (const dose of doses) {
        if (dose.confirmedBy !== actor.profile.id) continue;
        const medicine = await this.db.getMedicine(dose.medicineId);
        entries.push({
          type: "dose_confirmation",
          at: dose.confirmedAt ?? dose.updatedAt,
          patientId,
          doseLogId: dose.id,
          medicineName: medicine?.name ?? null,
          status: dose.status,
          note: dose.note,
        });
      }
      const notifications = await this.db.listNotifications({ caregiverId: actor.profile.id, patientId });
      for (const n of notifications) {
        let medicineName: string | null = null;
        if (n.doseLogId) {
          const dose = await this.db.getDose(n.doseLogId);
          if (dose) {
            const medicine = await this.db.getMedicine(dose.medicineId);
            medicineName = medicine?.name ?? null;
          }
        }
        entries.push({
          type: "escalation",
          at: n.createdAt,
          patientId,
          doseLogId: n.doseLogId,
          medicineName,
          status: n.reason,
          note: n.deliveredAt ? "Delivered" : "Queued for delivery",
        });
      }
    }
    entries.sort((a, b) => b.at.localeCompare(a.at));
    return opts.limit ? entries.slice(0, opts.limit) : entries;
  }

  /** Patient adds a caregiver. Only the patient can grant access. */
  async assign(
    actor: Actor,
    patientId: string,
    caregiverId: string,
    opts: { relationship?: string; canConfirm?: boolean } = {},
  ): Promise<CaregiverAssignment> {
    if (patientId !== actor.profile.id) {
      throw new AppError("FORBIDDEN", "Only the patient can assign caregivers");
    }
    if (caregiverId === patientId) {
      throw new AppError("VALIDATION_ERROR", "A patient cannot be their own caregiver");
    }
    const caregiver = await this.db.getProfile(caregiverId);
    if (!caregiver) throw notFound("Caregiver account not found");

    const existing = await this.db.getAssignment(patientId, caregiverId);
    if (existing) {
      return this.db.updateAssignment(existing.id, {
        status: "active",
        relationship: opts.relationship ?? existing.relationship,
        canConfirm: opts.canConfirm ?? existing.canConfirm,
      });
    }

    return this.db.insertAssignment({
      id: randomUUID(),
      patientId,
      caregiverId,
      relationship: opts.relationship ?? null,
      canConfirm: opts.canConfirm ?? true,
      status: "active",
      createdAt: new Date().toISOString(),
    });
  }

  async revoke(actor: Actor, assignmentId: string) {
    const assignments = await this.db.listAssignments({ patientId: actor.profile.id });
    const target = assignments.find((a) => a.id === assignmentId);
    if (!target) throw notFound("Caregiver assignment not found");
    return this.db.updateAssignment(target.id, { status: "revoked" });
  }

  /** Convenience for reports/dashboards: today's doses for an assigned patient. */
  async today(actor: Actor, patientId: string) {
    await assertPatientAccess(this.db, actor, patientId);
    const tz = await getPatientTimezone(this.db, patientId);
    const today = localDateInTz(new Date(), tz);
    await materializeDoses(this.db, patientId, tz, today, 1);
    return this.doses.dayView(actor, patientId, today, 1);
  }
}

export type { DoseLog };
