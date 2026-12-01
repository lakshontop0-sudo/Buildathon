/**
 * Domain types for MEDTRACK.
 *
 * Field names are camelCase in the application layer; the Supabase adapter maps
 * them to the snake_case columns defined in supabase/migrations (Member 3's
 * schema). Nothing outside db/supabaseDb.ts should know about column names.
 */

export type UserRole = "patient" | "caregiver" | "admin";

export type DoseStatus =
  | "pending"
  | "taken"
  | "skipped"
  | "missed"
  | "cancelled"
  | "superseded";

export type ScheduleStatus = "active" | "cancelled" | "superseded" | "completed";

export type HealthRecordType =
  | "blood_pressure"
  | "blood_glucose"
  | "heart_rate"
  | "body_temperature"
  | "weight"
  | "symptom"
  | "observation";

export type StockReason =
  | "dose_taken"
  | "dose_correction"
  | "refill"
  | "adjustment";

export interface Profile {
  id: string;
  fullName: string;
  role: UserRole;
  phone: string | null;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface Medicine {
  id: string;
  patientId: string;
  name: string;
  form: string;
  strength: string | null;
  instructions: string | null;
  /** Local calendar date, YYYY-MM-DD. */
  startDate: string;
  /** Local calendar date, YYYY-MM-DD; null = ongoing. */
  endDate: string | null;
  stockInitial: number;
  stockUnit: string;
  lowStockThreshold: number;
  refillLeadDays: number;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MedicineTiming {
  id: string;
  medicineId: string;
  /** Human label such as "Morning"; optional. */
  slotLabel: string | null;
  /** Local wall-clock time, HH:MM. */
  timeOfDay: string;
  /** 0 = Sunday ... 6 = Saturday. */
  daysOfWeek: number[];
  /** Units consumed when this dose is taken. */
  quantity: number;
  isActive: boolean;
  createdAt: string;
}

export interface Schedule {
  id: string;
  medicineId: string;
  patientId: string;
  version: number;
  status: ScheduleStatus;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface DoseLog {
  id: string;
  scheduleId: string;
  medicineId: string;
  patientId: string;
  timingId: string;
  /** UTC instant the dose is due. */
  scheduledFor: string;
  quantity: number;
  status: DoseStatus;
  confirmedBy: string | null;
  confirmedRole: "patient" | "caregiver" | "system" | null;
  confirmedAt: string | null;
  note: string | null;
  supersedesId: string | null;
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockLedgerEntry {
  id: string;
  medicineId: string;
  doseLogId: string | null;
  /** Negative = consumed, positive = added (refill or reversal). */
  delta: number;
  reason: StockReason;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CaregiverAssignment {
  id: string;
  patientId: string;
  caregiverId: string;
  relationship: string | null;
  canConfirm: boolean;
  status: "active" | "revoked";
  createdAt: string;
}

export interface EscalationRule {
  id: string;
  patientId: string;
  overdueAfterMinutes: number;
  escalateAfterMinutes: number;
  enabled: boolean;
  updatedAt: string;
}

export interface CaregiverNotification {
  id: string;
  patientId: string;
  caregiverId: string;
  doseLogId: string | null;
  reason: string;
  deliveredAt: string | null;
  createdAt: string;
}

export interface HealthRecord {
  id: string;
  patientId: string;
  recordType: HealthRecordType;
  valueNumeric: number | null;
  valueSecondary: number | null;
  unit: string | null;
  severity: number | null;
  measuredAt: string;
  note: string | null;
  recordedBy: string | null;
  createdAt: string;
}

/** Who is performing the action, resolved from the verified JWT. */
export interface Actor {
  profile: Profile;
}

export interface DoseListQuery {
  patientId: string;
  from?: string;
  to?: string;
  status?: DoseStatus[];
  medicineId?: string;
}
