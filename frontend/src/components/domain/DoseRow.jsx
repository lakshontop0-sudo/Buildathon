import { Check, Clock, MoreHorizontal, PillIcon, SkipForward } from "lucide-react";
import { DoseBadge } from "../ui/Bits.jsx";
import { formatTime, relativeMinutes } from "../../utils/datetime.js";

/**
 * One dose. `onConfirm` records taken/skipped; `onCorrect` opens the correction
 * flow (used when the dose is already recorded — the API rejects a second
 * confirmation with a different status, so the UI must offer correction).
 */
export function DoseRow({ dose, timezone, onConfirm, onCorrect, onHistory, busy = false, compact = false }) {
  const done = ["taken", "skipped", "missed", "cancelled", "superseded"].includes(dose.status);
  const rel = relativeMinutes(dose.scheduledFor);

  return (
    <div className={`group flex items-center gap-3 rounded-xl px-3 transition-colors hover:bg-navy-50/60 ${compact ? "py-2.5" : "py-3"}`}>
      <div className="flex w-[64px] shrink-0 flex-col items-center">
        <span className={`font-display text-[13px] font-bold ${dose.isOverdue && dose.status === "pending" ? "text-red-600" : "text-navy-800"}`}>
          {formatTime(dose.scheduledFor, timezone)}
        </span>
        <span className="text-[10px] font-medium text-navy-400">{dose.slotLabel ?? "Dose"}</span>
      </div>

      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ring-1 ${
        dose.status === "taken" ? "bg-mint-500/10 text-mint-600 ring-mint-500/20"
        : dose.status === "missed" ? "bg-red-500/10 text-red-500 ring-red-500/15"
        : "bg-white text-brand-600 ring-navy-900/[0.07]"
      }`}>
        <PillIcon size={16} />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold text-navy-950">{dose.medicineName}</p>
        <p className="truncate text-[11.5px] text-navy-400">
          {dose.quantity} {dose.medicineUnit ?? "unit"}
          {dose.status === "pending" && dose.isOverdue && <span className="font-semibold text-red-500"> · overdue by {rel.label}</span>}
          {dose.status === "pending" && !dose.isOverdue && <span> · due in {rel.label}</span>}
          {done && dose.confirmedRole && <span> · by {dose.confirmedRole}</span>}
        </p>
      </div>

      {done ? (
        <div className="flex items-center gap-1.5">
          <DoseBadge status={dose.status} />
          {onCorrect && dose.isCurrent && (
            <button
              onClick={() => onCorrect(dose)}
              className="rounded-lg p-1.5 text-navy-300 transition-colors hover:bg-white hover:text-navy-700"
              title="Correct this record"
              aria-label="Correct this record"
            >
              <MoreHorizontal size={15} />
            </button>
          )}
          {onHistory && (
            <button
              onClick={() => onHistory(dose)}
              className="rounded-lg p-1.5 text-navy-300 transition-colors hover:bg-white hover:text-navy-700"
              title="View history"
              aria-label="View history"
            >
              <Clock size={14} />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          {dose.isOverdue && <span className="hidden text-[10px] font-bold uppercase tracking-wide text-red-500 sm:inline">Overdue</span>}
          <button
            onClick={() => onConfirm(dose, "skipped")}
            disabled={busy}
            className="rounded-lg p-2 text-navy-400 transition-colors hover:bg-amber-50 hover:text-amber-600 disabled:opacity-40"
            title="Mark skipped"
            aria-label={`Mark ${dose.medicineName} skipped`}
          >
            <SkipForward size={15} />
          </button>
          <button
            onClick={() => onConfirm(dose, "taken")}
            disabled={busy}
            className="btn-primary btn-sm"
          >
            <Check size={14} /> Taken
          </button>
        </div>
      )}
    </div>
  );
}
