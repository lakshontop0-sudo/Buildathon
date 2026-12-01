import { randomUUID } from "node:crypto";

import type { Db } from "../db/port.js";
import type { Actor, HealthRecord, HealthRecordType } from "../types.js";
import type { HealthRecordInput } from "../validation.js";
import { assertPatientAccess } from "./access.js";

/**
 * Health tracking.
 *
 * These are personal RECORDS — readings and observations the patient or a
 * caregiver entered. Nothing here interprets a value as a diagnosis, and the
 * API never labels a reading "normal", "high" or "dangerous".
 */
export class HealthService {
  constructor(private readonly db: Db) {}

  async list(
    actor: Actor,
    patientId: string,
    q: { type?: HealthRecordType; from?: string; to?: string; limit?: number },
  ): Promise<HealthRecord[]> {
    await assertPatientAccess(this.db, actor, patientId);
    return this.db.listHealthRecords({
      patientId,
      type: q.type,
      from: q.from,
      to: q.to,
      limit: q.limit ?? 100,
    });
  }

  /** Most recent reading per metric, for the patient's dashboard. */
  async latest(actor: Actor, patientId: string): Promise<Partial<Record<HealthRecordType, HealthRecord>>> {
    await assertPatientAccess(this.db, actor, patientId);
    const types: HealthRecordType[] = [
      "blood_pressure",
      "blood_glucose",
      "heart_rate",
      "body_temperature",
      "weight",
      "symptom",
      "observation",
    ];
    const out: Partial<Record<HealthRecordType, HealthRecord>> = {};
    for (const type of types) {
      const rows = await this.db.listHealthRecords({ patientId, type, limit: 1 });
      const row = rows[0];
      if (row) out[type] = row;
    }
    return out;
  }

  async create(actor: Actor, patientId: string, input: HealthRecordInput): Promise<HealthRecord> {
    await assertPatientAccess(this.db, actor, patientId);
    const measuredAt = input.measuredAt ?? new Date().toISOString();

    const record: HealthRecord = {
      id: randomUUID(),
      patientId,
      recordType: input.recordType,
      valueNumeric: null,
      valueSecondary: null,
      unit: null,
      severity: null,
      measuredAt,
      note: input.note ?? null,
      recordedBy: actor.profile.id,
      createdAt: new Date().toISOString(),
    };

    switch (input.recordType) {
      case "blood_pressure":
        record.valueNumeric = input.systolic;
        record.valueSecondary = input.diastolic;
        record.unit = "mmHg";
        break;
      case "blood_glucose":
      case "heart_rate":
      case "body_temperature":
      case "weight":
        record.valueNumeric = input.value;
        record.unit = input.unit ?? null;
        break;
      case "symptom":
        record.severity = input.severity;
        record.note = input.note ?? null;
        break;
      case "observation":
        record.note = input.note ?? null;
        break;
    }

    return this.db.insertHealthRecord(record);
  }
}
