import type { Db } from "../db/port.js";
import type { Actor, DoseLog, DoseStatus } from "../types.js";
import { addDays, localDateInTz, startOfIsoWeek, zonedDateTimeToUtc } from "../time.js";
import { assertPatientAccess } from "./access.js";
import { getPatientTimezone, materializeDoses } from "./medicines.js";
import { StockService, type StockSummary } from "./stock.js";

export interface AdherenceTotals {
  /** Doses that were due in the window (excludes future and cancelled doses). */
  due: number;
  taken: number;
  skipped: number;
  missed: number;
  /** Past due but never confirmed and not yet auto-marked missed. */
  unconfirmed: number;
  /** Doses cancelled because the schedule changed — never counted as missed. */
  cancelled: number;
  adherenceRate: number | null;
}

export interface WeeklyRow extends AdherenceTotals {
  weekStart: string;
}

export interface MedicineBreakdown extends AdherenceTotals {
  medicineId: string;
  name: string;
}

export interface AdherenceReport {
  patientId: string;
  from: string;
  to: string;
  timezone: string;
  generatedAt: string;
  totals: AdherenceTotals;
  weekly: WeeklyRow[];
  byMedicine: MedicineBreakdown[];
  stock: StockSummary[];
}

const emptyTotals = (): AdherenceTotals => ({
  due: 0,
  taken: 0,
  skipped: 0,
  missed: 0,
  unconfirmed: 0,
  cancelled: 0,
  adherenceRate: null,
});

function accumulate(t: AdherenceTotals, dose: DoseLog, now: string): void {
  switch (dose.status) {
    case "cancelled":
      t.cancelled += 1;
      return;
    case "superseded":
      return; // superseded rows are history only; is_current already excludes them
    case "taken":
      t.taken += 1;
      break;
    case "skipped":
      t.skipped += 1;
      break;
    case "missed":
      t.missed += 1;
      break;
    case "pending":
      if (dose.scheduledFor > now) return; // not due yet -> not in the denominator
      t.unconfirmed += 1;
      break;
  }
  t.due += 1;
}

function finish(t: AdherenceTotals): AdherenceTotals {
  const rate = t.due === 0 ? null : Math.round((t.taken / t.due) * 1000) / 10;
  return { ...t, adherenceRate: rate };
}

/**
 * Reports & analytics.
 *
 * Rules that keep the numbers honest:
 *  - only doses that were actually due in the window are counted (future doses
 *    never dilute adherence)
 *  - cancelled doses (schedule changed or medicine removed) are reported
 *    separately and never counted as missed
 *  - superseded rows are excluded, so a corrected dose counts once
 */
export class ReportService {
  private readonly stock: StockService;

  constructor(private readonly db: Db) {
    this.stock = new StockService(db);
  }

  async adherence(actor: Actor, patientId: string, fromISO: string, toISO: string): Promise<AdherenceReport> {
    await assertPatientAccess(this.db, actor, patientId);
    const tz = await getPatientTimezone(this.db, patientId);
    const now = new Date().toISOString();

    const from = zonedDateTimeToUtc(fromISO, "00:00", tz).toISOString();
    const to = zonedDateTimeToUtc(addDays(toISO, 1), "00:00", tz).toISOString();

    // Make sure scheduled doses exist before counting them.
    const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
    await materializeDoses(this.db, patientId, tz, fromISO, days);

    const doses = await this.db.listDoses({ patientId, from, to, currentOnly: true, limit: 10_000 });

    const totals = emptyTotals();
    const weekly = new Map<string, AdherenceTotals>();
    const byMedicine = new Map<string, { name: string; totals: AdherenceTotals }>();

    for (const dose of doses) {
      accumulate(totals, dose, now);

      const week = startOfIsoWeek(localDateInTz(new Date(dose.scheduledFor), tz));
      const wk = weekly.get(week) ?? emptyTotals();
      accumulate(wk, dose, now);
      weekly.set(week, wk);

      const med = byMedicine.get(dose.medicineId) ?? { name: "", totals: emptyTotals() };
      accumulate(med.totals, dose, now);
      byMedicine.set(dose.medicineId, med);
    }

    for (const [medicineId, entry] of byMedicine) {
      if (!entry.name) {
        const medicine = await this.db.getMedicine(medicineId);
        entry.name = medicine?.name ?? "Unknown medicine";
      }
    }

    return {
      patientId,
      from: fromISO,
      to: toISO,
      timezone: tz,
      generatedAt: now,
      totals: finish(totals),
      weekly: [...weekly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([weekStart, t]) => ({ weekStart, ...finish(t) })),
      byMedicine: [...byMedicine.entries()]
        .map(([medicineId, entry]) => ({ medicineId, name: entry.name, ...finish(entry.totals) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      stock: await this.stock.summaries(patientId),
    };
  }

  async stockReport(actor: Actor, patientId: string): Promise<StockSummary[]> {
    await assertPatientAccess(this.db, actor, patientId);
    return this.stock.summaries(patientId);
  }

  /** Low-stock and refill-due items only, for the dashboard badge. */
  async refillAlerts(actor: Actor, patientId: string): Promise<StockSummary[]> {
    const all = await this.stockReport(actor, patientId);
    return all.filter((s) => s.refillReminder);
  }
}

export type { DoseStatus };
