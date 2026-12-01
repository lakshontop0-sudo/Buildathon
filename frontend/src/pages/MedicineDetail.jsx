import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Boxes, CalendarClock, ClipboardList, Loader2, PackagePlus, Pencil, PillIcon, SlidersHorizontal,
} from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { medicineService } from "../services/medicineService.js";
import { scheduleService } from "../services/scheduleService.js";
import { useToast } from "../context/ToastContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { Badge, DoseBadge, EmptyState, ErrorState, Skeleton } from "../components/ui/Bits.jsx";
import { Modal } from "../components/ui/Modal.jsx";
import { Field, Input, Textarea } from "../components/ui/Field.jsx";
import { formatDateOnly, formatTimeOfDay, formatDateTime, addDays, todayInTz } from "../utils/datetime.js";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function MedicineDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { timezone } = useAuth();

  const detail = useAsync(() => medicineService.get(id), [id]);
  const stock = useAsync(() => medicineService.stock(id), [id]);
  const ledger = useAsync(() => medicineService.ledger(id), [id]);
  const recent = useAsync(() => scheduleService.history({ from: addDays(todayInTz(timezone), -30), to: todayInTz(timezone), medicineId: id }), [id, timezone]);

  const [refillOpen, setRefillOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refill, setRefill] = useState({ quantity: 30, note: "" });
  const [adjust, setAdjust] = useState({ delta: -1, note: "" });

  const medicine = detail.data?.medicine;
  const timings = detail.data?.timings ?? [];
  const schedule = detail.data?.schedule;
  const s = stock.data;

  const submitRefill = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await medicineService.refill(id, { quantity: Number(refill.quantity), note: refill.note || undefined });
      toast.success(`Added ${refill.quantity} ${s?.unit ?? "units"} to stock.`);
      setRefillOpen(false);
      await Promise.all([stock.reload(), ledger.reload()]);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const submitAdjust = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await medicineService.adjust(id, { delta: Number(adjust.delta), note: adjust.note });
      toast.success("Stock adjusted. The ledger keeps both the old and new quantities.");
      setAdjustOpen(false);
      await Promise.all([stock.reload(), ledger.reload()]);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  if (detail.loading) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48" /></div>;
  if (detail.error) {
    return (
      <div className="card">
        <ErrorState error={detail.error} onRetry={detail.reload} />
        <div className="pb-6 text-center"><Link to="/app/medicines" className="link text-sm">Back to medicines</Link></div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/app/medicines" className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-400 hover:text-navy-700">
            <ArrowLeft size={13} /> Medicines
          </Link>
          <div className="mt-2 flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-cyanbrand-400 text-white">
              <PillIcon size={20} />
            </span>
            <div>
              <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">{medicine.name}</h2>
              <p className="text-sm text-navy-500">
                {[medicine.strength, medicine.form].filter(Boolean).join(" · ")}
                {schedule && <span className="text-navy-400"> · schedule v{schedule.version}</span>}
              </p>
            </div>
            <Badge tone={medicine.isActive ? "success" : "neutral"}>{medicine.isActive ? "active" : "stopped"}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <Link to={`/app/medicines/${id}/edit`} className="btn-secondary"><Pencil size={14} /> Edit</Link>
          <button onClick={() => setRefillOpen(true)} className="btn-primary"><PackagePlus size={14} /> Add refill</button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-5">
          <section className="card p-5">
            <h3 className="text-[15px] font-semibold text-navy-950">Schedule</h3>
            {timings.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No timings" compact />
            ) : (
              <ul className="mt-3 divide-y divide-navy-900/[0.06]">
                {timings.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="w-[86px] shrink-0 font-display text-[15px] font-bold text-navy-900">{formatTimeOfDay(t.timeOfDay)}</span>
                    <span className="min-w-0 flex-1 text-[13px] text-navy-600">{t.slotLabel || "Dose"} · {t.quantity} {medicine.stockUnit}</span>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                        <span
                          key={d}
                          className={`grid h-6 w-7 place-items-center rounded text-[10px] font-semibold ${
                            t.daysOfWeek.includes(d) ? "bg-brand-500/10 text-brand-600" : "bg-navy-50 text-navy-300"
                          }`}
                        >
                          {DAY_LABELS[d].slice(0, 1)}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 rounded-lg bg-[#f6f8fc] px-3 py-2 text-[11.5px] text-navy-500">
              These times are local wall-clock times in <strong className="text-navy-700">{timezone}</strong>. A dose is
              generated for each applicable day and converted to an exact UTC instant.
            </p>
          </section>

          <section className="card p-5">
            <h3 className="text-[15px] font-semibold text-navy-950">Details</h3>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
              {[
                ["Started", formatDateOnly(medicine.startDate)],
                ["Ends", medicine.endDate ? formatDateOnly(medicine.endDate) : "Ongoing"],
                ["Refill lead days", `${medicine.refillLeadDays} day(s)`],
                ["Low-stock threshold", `${medicine.lowStockThreshold} ${medicine.stockUnit}`],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">{k}</dt>
                  <dd className="mt-0.5 font-medium text-navy-800">{v}</dd>
                </div>
              ))}
              {medicine.instructions && (
                <div className="col-span-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">Instructions</dt>
                  <dd className="mt-0.5 leading-relaxed text-navy-700">{medicine.instructions}</dd>
                </div>
              )}
            </dl>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-navy-950">Recent doses</h3>
              <Link to="/app/schedule" className="text-[12px] font-semibold text-brand-600 hover:underline">Schedule</Link>
            </div>
            <div className="mt-3">
              {recent.loading ? <Skeleton className="h-20" /> : (recent.data?.length ?? 0) === 0 ? (
                <EmptyState icon={ClipboardList} title="No doses recorded in the last 30 days" compact />
              ) : (
                <ul className="divide-y divide-navy-900/[0.06]">
                  {recent.data.slice(0, 8).map((d) => (
                    <li key={d.id} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-[12.5px] text-navy-700">
                        {formatDateTime(d.scheduledFor, timezone)}
                      </span>
                      <DoseBadge status={d.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        <div className="space-y-5">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-navy-950">Stock</h3>
              <button onClick={() => setAdjustOpen(true)} className="btn-ghost btn-sm"><SlidersHorizontal size={13} /> Adjust</button>
            </div>
            {stock.loading ? <Skeleton className="mt-3 h-24" /> : !s ? (
              <ErrorState error={stock.error} onRetry={stock.reload} compact />
            ) : (
              <>
                <div className="mt-3 flex items-end gap-2">
                  <span className="font-display text-[2.2rem] font-extrabold leading-none text-navy-950">{s.remaining}</span>
                  <span className="pb-1 text-[12px] text-navy-400">{s.unit} remaining</span>
                </div>
                <div className={`mt-2 chip ${s.isLowStock ? "bg-amber-500/12 text-amber-700 ring-amber-500/25" : "bg-mint-500/12 text-mint-600 ring-mint-500/25"}`}>
                  {s.isLowStock ? "Low stock" : "Healthy stock"}
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-navy-100">
                  <div
                    className={`h-full rounded-full ${s.isLowStock ? "bg-amber-500" : "bg-gradient-to-r from-brand-500 to-cyanbrand-400"}`}
                    style={{ width: `${Math.min(100, Math.max(4, (s.remaining / Math.max(s.stockInitial + s.added, 1)) * 100))}%` }}
                  />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
                  {[
                    ["Consumed", `${s.consumed} ${s.unit}`],
                    ["Added", `${s.added} ${s.unit}`],
                    ["Daily usage", `${s.dailyUsage}/day`],
                    ["Days left", s.daysRemaining != null ? `${s.daysRemaining} days` : "—"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-navy-400">{k}</dt>
                      <dd className="font-semibold text-navy-800">{v}</dd>
                    </div>
                  ))}
                </dl>
                {s.refillBy && (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
                    Refill by {formatDateOnly(s.refillBy)} to avoid running out.
                  </p>
                )}
              </>
            )}
          </section>

          <section className="card p-5">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950"><Boxes size={15} className="text-navy-300" /> Stock ledger</h3>
            <p className="text-[11.5px] text-navy-400">Every movement, append-only.</p>
            <div className="mt-3 max-h-64 overflow-y-auto">
              {ledger.loading ? <Skeleton className="h-16" /> : (ledger.data?.length ?? 0) === 0 ? (
                <EmptyState icon={Boxes} title="No movements yet" compact />
              ) : (
                <ul className="divide-y divide-navy-900/[0.06]">
                  {ledger.data.map((e) => (
                    <li key={e.id} className="flex items-center gap-2.5 py-2">
                      <span className={`w-10 shrink-0 text-right text-[12px] font-bold ${e.delta > 0 ? "text-mint-600" : "text-navy-700"}`}>
                        {e.delta > 0 ? "+" : ""}{e.delta}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium capitalize text-navy-800">{e.reason.replace(/_/g, " ")}</p>
                        <p className="truncate text-[10.5px] text-navy-400">{formatDateTime(e.createdAt, timezone)}{e.note ? ` · ${e.note}` : ""}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* refill */}
      <Modal
        open={refillOpen} onClose={() => setRefillOpen(false)} title="Add a refill"
        description={`Current stock: ${s?.remaining ?? "—"} ${s?.unit ?? ""}`} size="sm"
        footer={<>
          <button className="btn-secondary" onClick={() => setRefillOpen(false)} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={submitRefill} disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : null} Add stock</button>
        </>}
      >
        <form onSubmit={submitRefill} className="space-y-4">
          <Field label="Quantity received" required>
            <Input type="number" min="1" value={refill.quantity} onChange={(e) => setRefill((r) => ({ ...r, quantity: e.target.value }))} autoFocus />
          </Field>
          <Field label="Note" hint="Optional — e.g. pharmacy name or batch.">
            <Input value={refill.note} onChange={(e) => setRefill((r) => ({ ...r, note: e.target.value }))} placeholder="Bought from…" />
          </Field>
        </form>
      </Modal>

      {/* adjust */}
      <Modal
        open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Adjust stock"
        description="For corrections such as spilled or expired units. A note is required." size="sm"
        footer={<>
          <button className="btn-secondary" onClick={() => setAdjustOpen(false)} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={submitAdjust} disabled={busy || !adjust.note.trim()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Save adjustment
          </button>
        </>}
      >
        <form onSubmit={submitAdjust} className="space-y-4">
          <Field label="Change" required hint="Negative removes units, positive adds them. Stock can never go below zero.">
            <Input type="number" value={adjust.delta} onChange={(e) => setAdjust((a) => ({ ...a, delta: e.target.value }))} autoFocus />
          </Field>
          <Field label="Reason" required>
            <Textarea value={adjust.note} onChange={(e) => setAdjust((a) => ({ ...a, note: e.target.value }))} placeholder="Six tablets damaged in the packet." />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
