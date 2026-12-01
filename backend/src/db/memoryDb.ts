import { randomUUID } from "node:crypto";

/**
 * In-memory implementation of the storage port.
 *
 * Used by the test suite and by `DATA_MODE=memory` local development. It mirrors
 * the constraints of the SQL schema where they matter for correctness:
 *  - one dose per (schedule, timing, scheduledFor)
 *  - one stock ledger entry per (doseLogId, reason)
 *  - one active caregiver assignment per (patient, caregiver)
 */
import { AppError, conflict } from "../errors.js";
import type {
  CaregiverAssignment,
  CaregiverNotification,
  DoseLog,
  EscalationRule,
  HealthRecord,
  Medicine,
  MedicineTiming,
  Profile,
  Schedule,
  StockLedgerEntry,
} from "../types.js";
import type { Db, DoseQuery } from "./port.js";

const clone = <T>(v: T): T => structuredClone(v);
const nowIso = () => new Date().toISOString();

export class MemoryDb implements Db {
  profiles = new Map<string, Profile>();
  medicines = new Map<string, Medicine>();
  timings = new Map<string, MedicineTiming>();
  schedules = new Map<string, Schedule>();
  doses = new Map<string, DoseLog>();
  ledger: StockLedgerEntry[] = [];
  assignments = new Map<string, CaregiverAssignment>();
  rules = new Map<string, EscalationRule>();
  notifications: CaregiverNotification[] = [];
  healthRecords: HealthRecord[] = [];

  /* profiles ------------------------------------------------------------- */
  async getProfile(id: string) {
    const p = this.profiles.get(id);
    return p ? clone(p) : null;
  }

  async insertProfile(p: Profile) {
    this.profiles.set(p.id, clone(p));
    return clone(p);
  }

  async updateProfile(id: string, patch: Partial<Profile>) {
    const cur = this.profiles.get(id);
    if (!cur) throw new AppError("NOT_FOUND", "Profile not found");
    const next = { ...cur, ...patch, id, updatedAt: nowIso() };
    this.profiles.set(id, next);
    return clone(next);
  }

  /* medicines ------------------------------------------------------------ */
  async listMedicines(patientId: string, opts: { includeInactive?: boolean } = {}) {
    return [...this.medicines.values()]
      .filter((m) => m.patientId === patientId)
      .filter((m) => (opts.includeInactive ? true : m.isActive))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(clone);
  }

  async getMedicine(id: string) {
    const m = this.medicines.get(id);
    return m ? clone(m) : null;
  }

  async insertMedicine(m: Medicine) {
    this.medicines.set(m.id, clone(m));
    return clone(m);
  }

  async updateMedicine(id: string, patch: Partial<Medicine>) {
    const cur = this.medicines.get(id);
    if (!cur) throw new AppError("NOT_FOUND", "Medicine not found");
    const next = { ...cur, ...patch, id, updatedAt: nowIso() };
    this.medicines.set(id, next);
    return clone(next);
  }

  /* timings -------------------------------------------------------------- */
  async listTimings(medicineId: string, opts: { activeOnly?: boolean } = {}) {
    return [...this.timings.values()]
      .filter((t) => t.medicineId === medicineId)
      .filter((t) => (opts.activeOnly ? t.isActive : true))
      .sort((a, b) => a.timeOfDay.localeCompare(b.timeOfDay))
      .map(clone);
  }

  async insertTiming(t: MedicineTiming) {
    this.timings.set(t.id, clone(t));
    return clone(t);
  }

  async deactivateTimings(medicineId: string) {
    for (const [id, t] of this.timings) {
      if (t.medicineId === medicineId) this.timings.set(id, { ...t, isActive: false });
    }
  }

  /* schedules ------------------------------------------------------------ */
  async listSchedules(q: {
    patientId?: string;
    medicineId?: string;
    status?: Schedule["status"][];
  }) {
    return [...this.schedules.values()]
      .filter((s) => (q.patientId ? s.patientId === q.patientId : true))
      .filter((s) => (q.medicineId ? s.medicineId === q.medicineId : true))
      .filter((s) => (q.status ? q.status.includes(s.status) : true))
      .map(clone);
  }

  async getSchedule(id: string) {
    const s = this.schedules.get(id);
    return s ? clone(s) : null;
  }

  async insertSchedule(s: Schedule) {
    this.schedules.set(s.id, clone(s));
    return clone(s);
  }

  async updateSchedule(id: string, patch: Partial<Schedule>) {
    const cur = this.schedules.get(id);
    if (!cur) throw new AppError("NOT_FOUND", "Schedule not found");
    const next = { ...cur, ...patch, id };
    this.schedules.set(id, next);
    return clone(next);
  }

  /* doses ---------------------------------------------------------------- */
  async getDose(id: string) {
    const d = this.doses.get(id);
    return d ? clone(d) : null;
  }

  async findDose(p: { scheduleId: string; timingId: string; scheduledFor: string }) {
    // The chain root is the generated row (supersedesId === null).
    const hit = [...this.doses.values()].find(
      (d) =>
        d.scheduleId === p.scheduleId &&
        d.timingId === p.timingId &&
        d.scheduledFor === p.scheduledFor &&
        d.supersedesId === null,
    );
    return hit ? clone(hit) : null;
  }

  async insertDose(d: DoseLog) {
    const current = [...this.doses.values()].find(
      (x) =>
        x.medicineId === d.medicineId &&
        x.timingId === d.timingId &&
        x.scheduledFor === d.scheduledFor &&
        x.isCurrent,
    );
    if (current) {
      // Generation is idempotent; a correction must supersede, not duplicate.
      if (d.supersedesId === null) return clone(current);
      throw conflict("A current dose already exists for this slot");
    }
    this.doses.set(d.id, clone(d));
    return clone(d);
  }

  async updateDose(id: string, patch: Partial<DoseLog>) {
    const cur = this.doses.get(id);
    if (!cur) throw new AppError("NOT_FOUND", "Dose not found");
    const next = { ...cur, ...patch, id, updatedAt: nowIso() };
    this.doses.set(id, next);
    return clone(next);
  }

  async listDoses(q: DoseQuery) {
    const rows = [...this.doses.values()]
      .filter((d) => (q.patientId ? d.patientId === q.patientId : true))
      .filter((d) => (q.medicineId ? d.medicineId === q.medicineId : true))
      .filter((d) => (q.scheduleId ? d.scheduleId === q.scheduleId : true))
      .filter((d) => (q.status ? q.status.includes(d.status) : true))
      .filter((d) => (q.currentOnly ? d.isCurrent : true))
      .filter((d) => (q.from ? d.scheduledFor >= q.from : true))
      .filter((d) => (q.to ? d.scheduledFor <= q.to : true))
      .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
      .map(clone);
    return q.limit ? rows.slice(0, q.limit) : rows;
  }

  /* stock ---------------------------------------------------------------- */
  async appendLedger(e: {
    medicineId: string;
    doseLogId?: string | null;
    delta: number;
    reason: StockLedgerEntry["reason"];
    note?: string | null;
    createdBy?: string | null;
  }) {
    if (
      e.doseLogId &&
      this.ledger.some((l) => l.doseLogId === e.doseLogId && l.reason === e.reason)
    ) {
      return null; // already recorded — protects against double decrement
    }
    const row: StockLedgerEntry = {
      id: randomUUID(),
      medicineId: e.medicineId,
      doseLogId: e.doseLogId ?? null,
      delta: e.delta,
      reason: e.reason,
      note: e.note ?? null,
      createdBy: e.createdBy ?? null,
      createdAt: nowIso(),
    };
    this.ledger.push(row);
    return clone(row);
  }

  async listLedger(medicineId: string) {
    return this.ledger.filter((l) => l.medicineId === medicineId).map(clone);
  }

  /* caregivers ----------------------------------------------------------- */
  async listAssignments(q: {
    patientId?: string;
    caregiverId?: string;
    activeOnly?: boolean;
  }) {
    return [...this.assignments.values()]
      .filter((a) => (q.patientId ? a.patientId === q.patientId : true))
      .filter((a) => (q.caregiverId ? a.caregiverId === q.caregiverId : true))
      .filter((a) => (q.activeOnly ? a.status === "active" : true))
      .map(clone);
  }

  async getAssignment(patientId: string, caregiverId: string) {
    const hit = [...this.assignments.values()].find(
      (a) => a.patientId === patientId && a.caregiverId === caregiverId,
    );
    return hit ? clone(hit) : null;
  }

  async insertAssignment(a: CaregiverAssignment) {
    const dup = await this.getAssignment(a.patientId, a.caregiverId);
    if (dup) throw conflict("This caregiver is already assigned to the patient");
    this.assignments.set(a.id, clone(a));
    return clone(a);
  }

  async updateAssignment(id: string, patch: Partial<CaregiverAssignment>) {
    const cur = this.assignments.get(id);
    if (!cur) throw new AppError("NOT_FOUND", "Caregiver assignment not found");
    const next = { ...cur, ...patch, id };
    this.assignments.set(id, next);
    return clone(next);
  }

  /* reminders ------------------------------------------------------------ */
  async getEscalationRule(patientId: string) {
    const r = this.rules.get(patientId);
    return r ? clone(r) : null;
  }

  async upsertEscalationRule(r: EscalationRule) {
    this.rules.set(r.patientId, clone(r));
    return clone(r);
  }

  async insertNotification(n: CaregiverNotification) {
    const dup = this.notifications.some(
      (x) =>
        x.caregiverId === n.caregiverId &&
        x.doseLogId === n.doseLogId &&
        x.reason === n.reason,
    );
    if (dup) return null;
    this.notifications.push(clone(n));
    return clone(n);
  }

  async listNotifications(q: { patientId?: string; caregiverId?: string; limit?: number }) {
    const rows = this.notifications
      .filter((n) => (q.patientId ? n.patientId === q.patientId : true))
      .filter((n) => (q.caregiverId ? n.caregiverId === q.caregiverId : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(clone);
    return q.limit ? rows.slice(0, q.limit) : rows;
  }

  /* health records ------------------------------------------------------- */
  async listHealthRecords(q: {
    patientId: string;
    type?: HealthRecord["recordType"];
    from?: string;
    to?: string;
    limit?: number;
  }) {
    const rows = this.healthRecords
      .filter((h) => h.patientId === q.patientId)
      .filter((h) => (q.type ? h.recordType === q.type : true))
      .filter((h) => (q.from ? h.measuredAt >= q.from : true))
      .filter((h) => (q.to ? h.measuredAt <= q.to : true))
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
      .map(clone);
    return q.limit ? rows.slice(0, q.limit) : rows;
  }

  async insertHealthRecord(r: HealthRecord) {
    this.healthRecords.push(clone(r));
    return clone(r);
  }
}
