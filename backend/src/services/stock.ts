import { AppError, notFound } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Actor, Medicine } from "../types.js";
import { addDays, localDateInTz } from "../time.js";
import { loadMedicineForActor, loadOwnMedicine } from "./access.js";

export interface StockSummary {
  medicineId: string;
  name: string;
  unit: string;
  stockInitial: number;
  /** Units consumed by recorded doses (positive number). */
  consumed: number;
  /** Units added by refills/adjustments (positive number). */
  added: number;
  remaining: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  /** Planned units per day, from the active timings. */
  dailyUsage: number;
  /** Estimated days of supply left; null when usage is 0 (unlimited / unknown). */
  daysRemaining: number | null;
  /** Date by which a refill should be arranged; null when not calculable. */
  refillBy: string | null;
  refillReminder: boolean;
}

/**
 * Stock is derived, never stored twice: remaining = stockInitial + sum(ledger).
 * Because the ledger has a unique (dose_log_id, reason) constraint, a retried or
 * edited dose can never subtract the same units twice.
 */
export class StockService {
  constructor(private readonly db: Db) {}

  async summary(actor: Actor, medicineId: string): Promise<StockSummary> {
    const medicine = await loadMedicineForActor(this.db, actor, medicineId);
    return this.build(medicine);
  }

  async summaries(patientId: string): Promise<StockSummary[]> {
    const medicines = await this.db.listMedicines(patientId, { includeInactive: false });
    const out: StockSummary[] = [];
    for (const m of medicines) out.push(await this.build(m));
    return out;
  }

  /** Adds units back to stock (a refill). */
  async refill(actor: Actor, medicineId: string, quantity: number, note?: string) {
    await loadOwnMedicine(this.db, actor, medicineId);
    await this.db.appendLedger({
      medicineId,
      delta: quantity,
      reason: "refill",
      note: note ?? "Refill",
      createdBy: actor.profile.id,
    });
    return this.summary(actor, medicineId);
  }

  /** Manual adjustment (lost/spilled units, stock count correction). */
  async adjust(actor: Actor, medicineId: string, delta: number, note: string) {
    await loadOwnMedicine(this.db, actor, medicineId);
    const current = await this.summary(actor, medicineId);
    if (current.remaining + delta < 0) {
      throw new AppError("VALIDATION_ERROR", "Adjustment would put stock below zero");
    }
    await this.db.appendLedger({
      medicineId,
      delta,
      reason: "adjustment",
      note,
      createdBy: actor.profile.id,
    });
    return this.summary(actor, medicineId);
  }

  async ledger(actor: Actor, medicineId: string) {
    await loadMedicineForActor(this.db, actor, medicineId);
    return this.db.listLedger(medicineId);
  }

  private async build(medicine: Medicine, now: Date = new Date()): Promise<StockSummary> {
    const ledger = await this.db.listLedger(medicine.id);
    let consumed = 0;
    let added = 0;
    for (const entry of ledger) {
      if (entry.delta < 0) consumed += -entry.delta;
      else added += entry.delta;
    }
    const remaining = Number((medicine.stockInitial + added - consumed).toFixed(3));

    const timings = await this.db.listTimings(medicine.id, { activeOnly: true });
    let dailyUsage = 0;
    for (const t of timings) {
      dailyUsage += t.quantity * (t.daysOfWeek.length / 7);
    }
    dailyUsage = Number(dailyUsage.toFixed(3));

    // Fall back to observed usage when no plan exists (e.g. timings paused).
    if (dailyUsage === 0 && ledger.length > 0) {
      const since = new Date(now.getTime() - 14 * 86_400_000).toISOString();
      const recent = ledger.filter((l) => l.createdAt >= since && l.delta < 0);
      const used = recent.reduce((sum, l) => sum + -l.delta, 0);
      dailyUsage = Number((used / 14).toFixed(3));
    }

    const daysRemaining = dailyUsage > 0 ? Math.floor(remaining / dailyUsage) : null;
    const today = localDateInTz(now, "UTC");
    const refillBy =
      daysRemaining === null ? null : addDays(today, Math.max(0, daysRemaining - medicine.refillLeadDays));
    const isLowStock = remaining <= medicine.lowStockThreshold;
    const refillReminder =
      medicine.isActive &&
      (isLowStock ||
        (daysRemaining !== null && daysRemaining <= medicine.refillLeadDays + 1));

    return {
      medicineId: medicine.id,
      name: medicine.name,
      unit: medicine.stockUnit,
      stockInitial: medicine.stockInitial,
      consumed,
      added,
      remaining,
      lowStockThreshold: medicine.lowStockThreshold,
      isLowStock,
      dailyUsage,
      daysRemaining,
      refillBy,
      refillReminder,
    };
  }

  async summaryForPatientRecord(medicineId: string): Promise<StockSummary> {
    const medicine = await this.db.getMedicine(medicineId);
    if (!medicine) throw notFound("Medicine not found");
    return this.build(medicine);
  }
}
