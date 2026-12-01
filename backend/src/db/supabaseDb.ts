import type { SupabaseClient } from "@supabase/supabase-js";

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

/* ------------------------------------------------------------------------- */
/* snake_case <-> camelCase mapping                                          */
/* ------------------------------------------------------------------------- */

const toSnakeKey = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const toCamelKey = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function toSnake<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    out[toSnakeKey(k)] = v;
  }
  return out;
}

function toCamel<T>(row: unknown): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    out[toCamelKey(k)] = v;
  }
  return out as T;
}

function mapRpcError(error: { message: string; code?: string }): never {
  if (error.code === "42501" || /FORBIDDEN/.test(error.message)) {
    throw new AppError("FORBIDDEN", "You are not allowed to change this dose");
  }
  if (error.code === "P0002" || /DOSE_NOT_FOUND/.test(error.message)) {
    throw new AppError("NOT_FOUND", "Dose not found");
  }
  if (error.code === "40001" || /STALE_DOSE/.test(error.message)) {
    throw new AppError("STALE_DOSE", "This dose was already corrected; reload it");
  }
  if (error.code === "22023") {
    throw new AppError("VALIDATION_ERROR", error.message.replace(/^[A-Z_]+:\s*/, ""));
  }
  throw new AppError("INTERNAL", error.message);
}

function unwrap<T>(res: { data: unknown; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) {
    if (res.error.code === "23505") throw conflict(`${what} already exists`);
    if (res.error.code === "PGRST116") throw new AppError("NOT_FOUND", `${what} not found`);
    throw new AppError("INTERNAL", res.error.message);
  }
  return res.data as T;
}

/**
 * PostgreSQL/Supabase implementation of the storage port.
 *
 * The client passed in carries the signed-in user's JWT, so every statement runs
 * under Row Level Security — the backend never needs to trust its own filters.
 * A service-role client is used only for the reminder sweep job.
 */
export class SupabaseDb implements Db {
  constructor(private readonly sb: SupabaseClient) {}

  /* profiles ------------------------------------------------------------- */
  async getProfile(id: string) {
    const res = await this.sb.from("profiles").select("*").eq("id", id).maybeSingle();
    return res.data ? toCamel<Profile>(res.data) : null;
  }

  async insertProfile(p: Profile) {
    const res = await this.sb.from("profiles").insert(toSnake(p as unknown as Record<string, unknown>)).select().single();
    return toCamel<Profile>(unwrap(res, "Profile"));
  }

  async updateProfile(id: string, patch: Partial<Profile>) {
    const body = toSnake(patch as Record<string, unknown>);
    delete body.id;
    delete body.updated_at;
    const res = await this.sb.from("profiles").update(body).eq("id", id).select().single();
    return toCamel<Profile>(unwrap(res, "Profile"));
  }

  /* medicines ------------------------------------------------------------ */
  async listMedicines(patientId: string, opts: { includeInactive?: boolean } = {}) {
    let q = this.sb.from("medicines").select("*").eq("patient_id", patientId);
    if (!opts.includeInactive) q = q.eq("is_active", true);
    const res = await q.order("name", { ascending: true });
    return unwrap<unknown[]>(res, "Medicines").map((r) => toCamel<Medicine>(r));
  }

  async getMedicine(id: string) {
    const res = await this.sb.from("medicines").select("*").eq("id", id).maybeSingle();
    return res.data ? toCamel<Medicine>(res.data) : null;
  }

  async insertMedicine(m: Medicine) {
    const res = await this.sb.from("medicines").insert(toSnake(m as unknown as Record<string, unknown>)).select().single();
    return toCamel<Medicine>(unwrap(res, "Medicine"));
  }

  async updateMedicine(id: string, patch: Partial<Medicine>) {
    const body = toSnake(patch as Record<string, unknown>);
    delete body.id;
    delete body.updated_at;
    const res = await this.sb.from("medicines").update(body).eq("id", id).select().single();
    return toCamel<Medicine>(unwrap(res, "Medicine"));
  }

  /* timings -------------------------------------------------------------- */
  async listTimings(medicineId: string, opts: { activeOnly?: boolean } = {}) {
    let q = this.sb.from("medicine_timings").select("*").eq("medicine_id", medicineId);
    if (opts.activeOnly) q = q.eq("is_active", true);
    const res = await q.order("time_of_day", { ascending: true });
    return unwrap<unknown[]>(res, "Timings").map((r) => toCamel<MedicineTiming>(r));
  }

  async insertTiming(t: MedicineTiming) {
    const res = await this.sb
      .from("medicine_timings")
      .insert(toSnake(t as unknown as Record<string, unknown>))
      .select()
      .single();
    return toCamel<MedicineTiming>(unwrap(res, "Timing"));
  }

  async deactivateTimings(medicineId: string) {
    const res = await this.sb.from("medicine_timings").update({ is_active: false }).eq("medicine_id", medicineId);
    if (res.error) throw new AppError("INTERNAL", res.error.message);
  }

  /* schedules ------------------------------------------------------------ */
  async listSchedules(q: { patientId?: string; medicineId?: string; status?: Schedule["status"][] }) {
    let query = this.sb.from("schedules").select("*");
    if (q.patientId) query = query.eq("patient_id", q.patientId);
    if (q.medicineId) query = query.eq("medicine_id", q.medicineId);
    if (q.status?.length) query = query.in("status", q.status);
    const res = await query;
    return unwrap<unknown[]>(res, "Schedules").map((r) => toCamel<Schedule>(r));
  }

  async getSchedule(id: string) {
    const res = await this.sb.from("schedules").select("*").eq("id", id).maybeSingle();
    return res.data ? toCamel<Schedule>(res.data) : null;
  }

  async insertSchedule(s: Schedule) {
    const res = await this.sb.from("schedules").insert(toSnake(s as unknown as Record<string, unknown>)).select().single();
    return toCamel<Schedule>(unwrap(res, "Schedule"));
  }

  async updateSchedule(id: string, patch: Partial<Schedule>) {
    const body = toSnake(patch as Record<string, unknown>);
    delete body.id;
    const res = await this.sb.from("schedules").update(body).eq("id", id).select().single();
    return toCamel<Schedule>(unwrap(res, "Schedule"));
  }

  /* doses ---------------------------------------------------------------- */
  async getDose(id: string) {
    const res = await this.sb.from("dose_logs").select("*").eq("id", id).maybeSingle();
    return res.data ? toCamel<DoseLog>(res.data) : null;
  }

  async findDose(p: { scheduleId: string; timingId: string; scheduledFor: string }) {
    const res = await this.sb
      .from("dose_logs")
      .select("*")
      .eq("schedule_id", p.scheduleId)
      .eq("timing_id", p.timingId)
      .eq("scheduled_for", p.scheduledFor)
      .maybeSingle();
    return res.data ? toCamel<DoseLog>(res.data) : null;
  }

  async insertDose(d: DoseLog) {
    const row = toSnake(d as unknown as Record<string, unknown>);
    const res = await this.sb.from("dose_logs").insert(row).select();
    if (!res.error) {
      const created = (res.data as unknown[] | null)?.[0];
      if (created) return toCamel<DoseLog>(created);
    }
    // A generated dose already exists for this slot -> return it (idempotent).
    if (res.error?.code === "23505" && d.supersedesId === null) {
      const existing = await this.findDose(d);
      if (existing) return existing;
    }
    if (res.error) throw new AppError("INTERNAL", res.error.message);
    throw new AppError("INTERNAL", "Dose could not be created");
  }

  async updateDose(id: string, patch: Partial<DoseLog>) {
    const body = toSnake(patch as Record<string, unknown>);
    delete body.id;
    delete body.updated_at;
    const res = await this.sb.from("dose_logs").update(body).eq("id", id).select().single();
    return toCamel<DoseLog>(unwrap(res, "Dose"));
  }

  async listDoses(q: DoseQuery) {
    let query = this.sb.from("dose_logs").select("*");
    if (q.patientId) query = query.eq("patient_id", q.patientId);
    if (q.medicineId) query = query.eq("medicine_id", q.medicineId);
    if (q.scheduleId) query = query.eq("schedule_id", q.scheduleId);
    if (q.status?.length) query = query.in("status", q.status);
    if (q.currentOnly) query = query.eq("is_current", true);
    if (q.from) query = query.gte("scheduled_for", q.from);
    if (q.to) query = query.lte("scheduled_for", q.to);
    query = query.order("scheduled_for", { ascending: true });
    if (q.limit) query = query.limit(q.limit);
    const res = await query;
    return unwrap<unknown[]>(res, "Doses").map((r) => toCamel<DoseLog>(r));
  }

  /* atomic dose operations (see supabase/migrations/0002_rls_and_rpc.sql) - */
  async rpcConfirmDose(args: {
    doseId: string;
    status: "taken" | "skipped";
    actorId: string;
    note?: string | null;
    quantity?: number | null;
  }) {
    const res = await this.sb.rpc("confirm_dose", {
      p_dose_log_id: args.doseId,
      p_status: args.status,
      p_actor: args.actorId,
      p_note: args.note ?? null,
      p_quantity: args.quantity ?? null,
    });
    if (res.error) mapRpcError(res.error);
    return toCamel<DoseLog>(res.data);
  }

  async rpcCorrectDose(args: {
    doseId: string;
    status: "taken" | "skipped";
    reason: string;
    actorId: string;
    quantity?: number | null;
  }) {
    const res = await this.sb.rpc("correct_dose", {
      p_dose_log_id: args.doseId,
      p_status: args.status,
      p_reason: args.reason,
      p_actor: args.actorId,
      p_quantity: args.quantity ?? null,
    });
    if (res.error) mapRpcError(res.error);
    return toCamel<DoseLog>(res.data);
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
    const res = await this.sb
      .from("stock_ledger")
      .insert({
        medicine_id: e.medicineId,
        dose_log_id: e.doseLogId ?? null,
        delta: e.delta,
        reason: e.reason,
        note: e.note ?? null,
        created_by: e.createdBy ?? null,
      })
      .select();
    if (res.error) {
      // unique (dose_log_id, reason) -> the movement was already recorded
      if (res.error.code === "23505") return null;
      throw new AppError("INTERNAL", res.error.message);
    }
    const row = (res.data as unknown[])[0];
    return row ? toCamel<StockLedgerEntry>(row) : null;
  }

  async listLedger(medicineId: string) {
    const res = await this.sb
      .from("stock_ledger")
      .select("*")
      .eq("medicine_id", medicineId)
      .order("created_at", { ascending: true });
    return unwrap<unknown[]>(res, "Stock ledger").map((r) => toCamel<StockLedgerEntry>(r));
  }

  /* caregivers ----------------------------------------------------------- */
  async listAssignments(q: { patientId?: string; caregiverId?: string; activeOnly?: boolean }) {
    let query = this.sb.from("caregiver_assignments").select("*");
    if (q.patientId) query = query.eq("patient_id", q.patientId);
    if (q.caregiverId) query = query.eq("caregiver_id", q.caregiverId);
    if (q.activeOnly) query = query.eq("status", "active");
    const res = await query;
    return unwrap<unknown[]>(res, "Caregiver assignments").map((r) => toCamel<CaregiverAssignment>(r));
  }

  async getAssignment(patientId: string, caregiverId: string) {
    const res = await this.sb
      .from("caregiver_assignments")
      .select("*")
      .eq("patient_id", patientId)
      .eq("caregiver_id", caregiverId)
      .maybeSingle();
    return res.data ? toCamel<CaregiverAssignment>(res.data) : null;
  }

  async insertAssignment(a: CaregiverAssignment) {
    const res = await this.sb
      .from("caregiver_assignments")
      .insert(toSnake(a as unknown as Record<string, unknown>))
      .select()
      .single();
    return toCamel<CaregiverAssignment>(unwrap(res, "Caregiver assignment"));
  }

  async updateAssignment(id: string, patch: Partial<CaregiverAssignment>) {
    const body = toSnake(patch as Record<string, unknown>);
    delete body.id;
    const res = await this.sb
      .from("caregiver_assignments")
      .update(body)
      .eq("id", id)
      .select()
      .single();
    return toCamel<CaregiverAssignment>(unwrap(res, "Caregiver assignment"));
  }

  /* reminders ------------------------------------------------------------ */
  async getEscalationRule(patientId: string) {
    const res = await this.sb.from("escalation_rules").select("*").eq("patient_id", patientId).maybeSingle();
    return res.data ? toCamel<EscalationRule>(res.data) : null;
  }

  async upsertEscalationRule(r: EscalationRule) {
    const res = await this.sb
      .from("escalation_rules")
      .upsert(toSnake(r as unknown as Record<string, unknown>), { onConflict: "patient_id" })
      .select()
      .single();
    return toCamel<EscalationRule>(unwrap(res, "Escalation rule"));
  }

  async insertNotification(n: CaregiverNotification) {
    const res = await this.sb
      .from("caregiver_notifications")
      .upsert(toSnake(n as unknown as Record<string, unknown>), {
        onConflict: "caregiver_id,dose_log_id,reason",
        ignoreDuplicates: true,
      })
      .select();
    if (res.error) throw new AppError("INTERNAL", res.error.message);
    const row = (res.data as unknown[] | null)?.[0];
    return row ? toCamel<CaregiverNotification>(row) : null;
  }

  async listNotifications(q: { patientId?: string; caregiverId?: string; limit?: number }) {
    let query = this.sb.from("caregiver_notifications").select("*");
    if (q.patientId) query = query.eq("patient_id", q.patientId);
    if (q.caregiverId) query = query.eq("caregiver_id", q.caregiverId);
    query = query.order("created_at", { ascending: false });
    if (q.limit) query = query.limit(q.limit);
    const res = await query;
    return unwrap<unknown[]>(res, "Notifications").map((r) => toCamel<CaregiverNotification>(r));
  }

  /* health records ------------------------------------------------------- */
  async listHealthRecords(q: {
    patientId: string;
    type?: HealthRecord["recordType"];
    from?: string;
    to?: string;
    limit?: number;
  }) {
    let query = this.sb.from("health_records").select("*").eq("patient_id", q.patientId);
    if (q.type) query = query.eq("record_type", q.type);
    if (q.from) query = query.gte("measured_at", q.from);
    if (q.to) query = query.lte("measured_at", q.to);
    query = query.order("measured_at", { ascending: false }).limit(q.limit ?? 100);
    const res = await query;
    return unwrap<unknown[]>(res, "Health records").map((r) => toCamel<HealthRecord>(r));
  }

  async insertHealthRecord(r: HealthRecord) {
    const res = await this.sb
      .from("health_records")
      .insert(toSnake(r as unknown as Record<string, unknown>))
      .select()
      .single();
    return toCamel<HealthRecord>(unwrap(res, "Health record"));
  }
}
