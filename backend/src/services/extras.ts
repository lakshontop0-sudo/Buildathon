/**
 * Additive features that sit beside the core medication domain:
 * prescriptions, the audit trail, notification read-state and the assistant's
 * rate limiting.
 *
 * Both adapters implement the same small interface. The Supabase adapter needs
 * migration 0003_extras.sql (shipped alongside); the memory adapter is what
 * local development and the tests run on.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface Prescription {
  id: string;
  patientId: string;
  medicineId: string | null;
  doctorName: string | null;
  hospital: string | null;
  prescriptionDate: string;
  notes: string | null;
  fileName: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  patientId: string | null;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ExtraStore {
  listPrescriptions(patientId: string): Promise<Prescription[]>;
  insertPrescription(p: Prescription): Promise<Prescription>;
  deletePrescription(patientId: string, id: string): Promise<boolean>;

  pushAudit(e: AuditEntry): Promise<void>;
  listAudit(patientId: string | null, limit: number): Promise<AuditEntry[]>;

  getReadIds(patientId: string): Promise<string[]>;
  markRead(patientId: string, ids: string[]): Promise<void>;
}

/* ------------------------------------------------------------------ memory */

export class MemoryExtras implements ExtraStore {
  private prescriptions = new Map<string, Prescription>();
  private audit: AuditEntry[] = [];
  private read = new Map<string, Set<string>>();

  async listPrescriptions(patientId: string): Promise<Prescription[]> {
    return [...this.prescriptions.values()]
      .filter((p) => p.patientId === patientId)
      .sort((a, b) => b.prescriptionDate.localeCompare(a.prescriptionDate));
  }

  async insertPrescription(p: Prescription): Promise<Prescription> {
    this.prescriptions.set(p.id, p);
    return p;
  }

  async deletePrescription(patientId: string, id: string): Promise<boolean> {
    const row = this.prescriptions.get(id);
    if (!row || row.patientId !== patientId) return false;
    this.prescriptions.delete(id);
    return true;
  }

  async pushAudit(e: AuditEntry): Promise<void> {
    this.audit.unshift(e);
    if (this.audit.length > 5000) this.audit.length = 5000;
  }

  async listAudit(patientId: string | null, limit: number): Promise<AuditEntry[]> {
    const rows = patientId ? this.audit.filter((e) => e.patientId === patientId) : this.audit;
    return rows.slice(0, limit);
  }

  async getReadIds(patientId: string): Promise<string[]> {
    return [...(this.read.get(patientId) ?? new Set<string>())];
  }

  async markRead(patientId: string, ids: string[]): Promise<void> {
    const set = this.read.get(patientId) ?? new Set<string>();
    ids.forEach((id) => set.add(id));
    this.read.set(patientId, set);
  }
}

/* ---------------------------------------------------------------- supabase */

export class SupabaseExtras implements ExtraStore {
  constructor(private sb: SupabaseClient) {}

  async listPrescriptions(patientId: string): Promise<Prescription[]> {
    const { data, error } = await this.sb
      .from("prescriptions")
      .select("*")
      .eq("patient_id", patientId)
      .order("prescription_date", { ascending: false });
    if (error) throw new Error(`prescriptions: ${error.message}`);
    return (data ?? []).map(mapPrescription);
  }

  async insertPrescription(p: Prescription): Promise<Prescription> {
    const { data, error } = await this.sb
      .from("prescriptions")
      .insert({
        id: p.id,
        patient_id: p.patientId,
        medicine_id: p.medicineId,
        doctor_name: p.doctorName,
        hospital: p.hospital,
        prescription_date: p.prescriptionDate,
        notes: p.notes,
        file_name: p.fileName,
        created_by: p.createdBy,
      })
      .select("*")
      .single();
    if (error) throw new Error(`prescriptions: ${error.message}`);
    return mapPrescription(data);
  }

  async deletePrescription(patientId: string, id: string): Promise<boolean> {
    const { error, count } = await this.sb
      .from("prescriptions")
      .delete({ count: "exact" })
      .eq("id", id)
      .eq("patient_id", patientId);
    if (error) throw new Error(`prescriptions: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async pushAudit(e: AuditEntry): Promise<void> {
    const { error } = await this.sb.from("audit_logs").insert({
      id: e.id,
      patient_id: e.patientId,
      actor_id: e.actorId,
      actor_name: e.actorName,
      actor_role: e.actorRole,
      action: e.action,
      entity: e.entity,
      entity_id: e.entityId,
      summary: e.summary,
      metadata: e.metadata,
    });
    // The audit trail must never break the request it is recording.
    if (error) console.warn("[medtrack] audit insert failed:", error.message);
  }

  async listAudit(patientId: string | null, limit: number): Promise<AuditEntry[]> {
    let q = this.sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(limit);
    if (patientId) q = q.eq("patient_id", patientId);
    const { data, error } = await q;
    if (error) throw new Error(`audit_logs: ${error.message}`);
    return (data ?? []).map((r: any) => ({
      id: r.id,
      patientId: r.patient_id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      actorRole: r.actor_role,
      action: r.action,
      entity: r.entity,
      entityId: r.entity_id,
      summary: r.summary,
      metadata: r.metadata,
      createdAt: r.created_at,
    }));
  }

  async getReadIds(patientId: string): Promise<string[]> {
    const { data, error } = await this.sb.from("notification_reads").select("notification_id").eq("patient_id", patientId);
    if (error) return [];
    return (data ?? []).map((r: any) => String(r.notification_id));
  }

  async markRead(patientId: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const { error } = await this.sb
      .from("notification_reads")
      .upsert(ids.map((id) => ({ patient_id: patientId, notification_id: id })), { onConflict: "patient_id,notification_id" });
    if (error) console.warn("[medtrack] markRead failed:", error.message);
  }
}

function mapPrescription(r: any): Prescription {
  return {
    id: r.id,
    patientId: r.patient_id,
    medicineId: r.medicine_id,
    doctorName: r.doctor_name,
    hospital: r.hospital,
    prescriptionDate: r.prescription_date,
    notes: r.notes,
    fileName: r.file_name,
    createdBy: r.created_by,
    createdAt: r.created_at,
  };
}

/* ------------------------------------------------------ assistant rate limit */

const buckets = new Map<string, number[]>();

/** Simple sliding window: `limit` calls per `windowMs` per user. */
export function allowAssistantCall(userId: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now();
  const hits = (buckets.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(userId, hits);
    return false;
  }
  hits.push(now);
  buckets.set(userId, hits);
  return true;
}
