import { randomUUID } from "node:crypto";

import type { Db } from "../db/port.js";
import type { Actor, DoseLog, EscalationRule } from "../types.js";
import { localDateInTz, minutesBetween } from "../time.js";
import { AppError } from "../errors.js";
import { assertPatientAccess } from "./access.js";
import { DoseService, type DoseView } from "./doses.js";
import { getPatientTimezone, materializeDoses } from "./medicines.js";

export interface SweepResult {
  evaluatedAt: string;
  patientsScanned: number;
  markedMissed: number;
  notificationsCreated: number;
  escalations: Array<{
    patientId: string;
    doseLogId: string;
    minutesOverdue: number;
    caregiverIds: string[];
  }>;
}

/**
 * Reminders.
 *
 * This module produces reminder DATA for the frontend and records caregiver
 * escalation rows; it deliberately does not promise push notifications. Reliable
 * delivery needs a notification service (Web Push / APNs / FCM, or email), which
 * the sweep output feeds. The sweep itself is idempotent and safe to run from a
 * cron job or a Supabase Edge Function.
 */
export class ReminderService {
  private readonly doses: DoseService;

  constructor(private readonly db: Db) {
    this.doses = new DoseService(db);
  }

  /** Doses due within the next `withinMinutes`, including any already overdue. */
  async upcoming(actor: Actor, patientId: string, withinMinutes = 60): Promise<DoseView[]> {
    await assertPatientAccess(this.db, actor, patientId);
    const now = new Date();
    const tz = await getPatientTimezone(this.db, patientId);
    // Materialise today and tomorrow so early-morning doses exist before they're due.
    await materializeDoses(this.db, patientId, tz, localDateInTz(now, tz), 2);

    const horizon = new Date(now.getTime() + withinMinutes * 60_000).toISOString();
    const rows = await this.db.listDoses({
      patientId,
      status: ["pending"],
      currentOnly: true,
      to: horizon,
    });
    const all = await this.doses.dayView(actor, patientId, localDateInTz(now, tz), 2);
    const byId = new Map(all.map((d) => [d.id, d]));
    return rows.map((r) => byId.get(r.id) ?? ({ ...r, medicineName: "", medicineUnit: "", slotLabel: null, isOverdue: false, localDate: "" } as DoseView));
  }

  /** Unconfirmed doses whose due time has passed. */
  async overdue(actor: Actor, patientId: string): Promise<DoseView[]> {
    await assertPatientAccess(this.db, actor, patientId);
    const now = new Date().toISOString();
    const rows = await this.db.listDoses({
      patientId,
      status: ["pending"],
      currentOnly: true,
      to: now,
    });
    const tz = await getPatientTimezone(this.db, patientId);
    return rows.map((r) => ({
      ...r,
      medicineName: "",
      medicineUnit: "",
      slotLabel: null,
      isOverdue: true,
      localDate: localDateInTz(new Date(r.scheduledFor), tz),
    }));
  }

  async getRule(patientId: string): Promise<EscalationRule> {
    return (
      (await this.db.getEscalationRule(patientId)) ?? {
        id: randomUUID(),
        patientId,
        overdueAfterMinutes: 60,
        escalateAfterMinutes: 120,
        enabled: true,
        updatedAt: new Date().toISOString(),
      }
    );
  }

  async setRule(actor: Actor, patientId: string, input: {
    overdueAfterMinutes: number;
    escalateAfterMinutes: number;
    enabled: boolean;
  }): Promise<EscalationRule> {
    if (patientId !== actor.profile.id) {
      throw new AppError("FORBIDDEN", "Only the patient can change their escalation rules");
    }
    return this.db.upsertEscalationRule({
      id: randomUUID(),
      patientId,
      overdueAfterMinutes: input.overdueAfterMinutes,
      escalateAfterMinutes: input.escalateAfterMinutes,
      enabled: input.enabled,
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * One sweep across every patient with unconfirmed doses.
   * 1. marks doses past the grace period as missed
   * 2. records caregiver escalation rows for doses past the escalation threshold
   */
  async sweep(now: Date = new Date()): Promise<SweepResult> {
    const pending = await this.db.listDoses({
      status: ["pending"],
      currentOnly: true,
      to: now.toISOString(),
      limit: 5000,
    });

    const byPatient = new Map<string, DoseLog[]>();
    for (const dose of pending) {
      const list = byPatient.get(dose.patientId) ?? [];
      list.push(dose);
      byPatient.set(dose.patientId, list);
    }

    const result: SweepResult = {
      evaluatedAt: now.toISOString(),
      patientsScanned: byPatient.size,
      markedMissed: 0,
      notificationsCreated: 0,
      escalations: [],
    };

    for (const [patientId, doses] of byPatient) {
      const rule = await this.getRule(patientId);
      const grace = rule.overdueAfterMinutes;

      for (const dose of doses) {
        const minutesOverdue = minutesBetween(dose.scheduledFor, now);
        if (minutesOverdue < 0) continue;

        if (minutesOverdue >= grace) {
          await this.db.updateDose(dose.id, {
            status: "missed",
            confirmedRole: "system",
            confirmedAt: now.toISOString(),
            note: dose.note ?? "Marked missed automatically (no confirmation received)",
          });
          result.markedMissed += 1;
        }

        if (!rule.enabled || minutesOverdue < rule.escalateAfterMinutes) continue;
        const caregivers = await this.db.listAssignments({ patientId, activeOnly: true });
        const notified: string[] = [];
        for (const assignment of caregivers) {
          const created = await this.db.insertNotification({
            id: randomUUID(),
            patientId,
            caregiverId: assignment.caregiverId,
            doseLogId: dose.id,
            reason: "dose_overdue",
            deliveredAt: null,
            createdAt: now.toISOString(),
          });
          if (created) {
            result.notificationsCreated += 1;
            notified.push(assignment.caregiverId);
          }
        }
        if (notified.length > 0) {
          result.escalations.push({
            patientId,
            doseLogId: dose.id,
            minutesOverdue,
            caregiverIds: notified,
          });
        }
      }
    }
    return result;
  }

  /** Next 24h of doses for a patient, for the frontend reminder banner. */
  async todayAndTomorrow(actor: Actor, patientId: string): Promise<DoseView[]> {
    await assertPatientAccess(this.db, actor, patientId);
    const tz = await getPatientTimezone(this.db, patientId);
    const today = localDateInTz(new Date(), tz);
    return this.doses.dayView(actor, patientId, today, 2);
  }
}
