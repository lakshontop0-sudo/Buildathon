import type {
  CaregiverAssignment,
  CaregiverNotification,
  DoseLog,
  DoseStatus,
  EscalationRule,
  HealthRecord,
  HealthRecordType,
  Medicine,
  MedicineTiming,
  Profile,
  Schedule,
  ScheduleStatus,
  StockLedgerEntry,
  StockReason,
} from "../types.js";

export interface DoseQuery {
  patientId?: string;
  medicineId?: string;
  scheduleId?: string;
  from?: string;
  to?: string;
  status?: DoseStatus[];
  currentOnly?: boolean;
  limit?: number;
}

/**
 * Storage port. Two adapters implement it:
 *  - SupabaseDb — the production path (PostgreSQL through Supabase)
 *  - MemoryDb   — deterministic in-memory store used by tests and local dev
 *
 * Keeping the port narrow means the business logic in src/services is testable
 * without a live database, and swapping the storage engine never touches it.
 */
export interface Db {
  /* profiles */
  getProfile(id: string): Promise<Profile | null>;
  insertProfile(p: Profile): Promise<Profile>;
  updateProfile(id: string, patch: Partial<Profile>): Promise<Profile>;

  /* medicines */
  listMedicines(patientId: string, opts?: { includeInactive?: boolean }): Promise<Medicine[]>;
  getMedicine(id: string): Promise<Medicine | null>;
  insertMedicine(m: Medicine): Promise<Medicine>;
  updateMedicine(id: string, patch: Partial<Medicine>): Promise<Medicine>;

  /* timings */
  listTimings(medicineId: string, opts?: { activeOnly?: boolean }): Promise<MedicineTiming[]>;
  insertTiming(t: MedicineTiming): Promise<MedicineTiming>;
  deactivateTimings(medicineId: string): Promise<void>;

  /* schedules */
  listSchedules(q: {
    patientId?: string;
    medicineId?: string;
    status?: ScheduleStatus[];
  }): Promise<Schedule[]>;
  getSchedule(id: string): Promise<Schedule | null>;
  insertSchedule(s: Schedule): Promise<Schedule>;
  updateSchedule(id: string, patch: Partial<Schedule>): Promise<Schedule>;

  /* doses */
  getDose(id: string): Promise<DoseLog | null>;
  findDose(p: {
    scheduleId: string;
    timingId: string;
    scheduledFor: string;
  }): Promise<DoseLog | null>;
  /** Idempotent by design: a duplicate (schedule, timing, scheduledFor) returns the existing row. */
  insertDose(d: DoseLog): Promise<DoseLog>;
  updateDose(id: string, patch: Partial<DoseLog>): Promise<DoseLog>;
  listDoses(q: DoseQuery): Promise<DoseLog[]>;
  /**
   * Optional atomic implementations (PostgreSQL RPC). When present the services
   * use them instead of the multi-statement fallback, so a confirmation and its
   * stock movement commit together.
   */
  rpcConfirmDose?(args: {
    doseId: string;
    status: "taken" | "skipped";
    actorId: string;
    note?: string | null;
    quantity?: number | null;
  }): Promise<DoseLog>;
  rpcCorrectDose?(args: {
    doseId: string;
    status: "taken" | "skipped";
    reason: string;
    actorId: string;
    quantity?: number | null;
  }): Promise<DoseLog>;

  /* stock */
  /** Returns null when this dose/reason combination was already recorded (no double decrement). */
  appendLedger(e: {
    medicineId: string;
    doseLogId?: string | null;
    delta: number;
    reason: StockReason;
    note?: string | null;
    createdBy?: string | null;
  }): Promise<StockLedgerEntry | null>;
  listLedger(medicineId: string): Promise<StockLedgerEntry[]>;

  /* caregivers */
  listAssignments(q: {
    patientId?: string;
    caregiverId?: string;
    activeOnly?: boolean;
  }): Promise<CaregiverAssignment[]>;
  getAssignment(patientId: string, caregiverId: string): Promise<CaregiverAssignment | null>;
  insertAssignment(a: CaregiverAssignment): Promise<CaregiverAssignment>;
  updateAssignment(id: string, patch: Partial<CaregiverAssignment>): Promise<CaregiverAssignment>;

  /* reminders */
  getEscalationRule(patientId: string): Promise<EscalationRule | null>;
  upsertEscalationRule(r: EscalationRule): Promise<EscalationRule>;
  insertNotification(n: CaregiverNotification): Promise<CaregiverNotification | null>;
  listNotifications(q: {
    patientId?: string;
    caregiverId?: string;
    limit?: number;
  }): Promise<CaregiverNotification[]>;

  /* health records */
  listHealthRecords(q: {
    patientId: string;
    type?: HealthRecordType;
    from?: string;
    to?: string;
    limit?: number;
  }): Promise<HealthRecord[]>;
  insertHealthRecord(r: HealthRecord): Promise<HealthRecord>;
}
