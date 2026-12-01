import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Boxes, ChevronDown, Loader2, PackagePlus, SlidersHorizontal } from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { reportService } from "../services/reportService.js";
import { medicineService } from "../services/medicineService.js";
import { useToast } from "../context/ToastContext.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { Badge, EmptyState, ErrorState, PageSkeleton, Skeleton } from "../components/ui/Bits.jsx";
import { Modal } from "../components/ui/Modal.jsx";
import { Field, Input, Textarea } from "../components/ui/Field.jsx";
import { formatDateOnly, formatDateTime } from "../utils/datetime.js";

export default function Stock() {
  const toast = useToast();
  const { timezone } = useAuth();
  const stock = useAsync(() => reportService.stock(), []);
  const alerts = useAsync(() => reportService.refillAlerts(), []);
  const [expanded, setExpanded] = useState(null);
  const [refillTarget, setRefillTarget] = useState(null);
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [form, setForm] = useState({ quantity: 30, delta: -1, note: "" });
  const [busy, setBusy] = useState(false);

  const rows = stock.data ?? [];
  const alertIds = new Set((alerts.data ?? []).map((a) => a.medicineId));

  const submitRefill = async () => {
    setBusy(true);
    try {
      await medicineService.refill(refillTarget.medicineId, { quantity: Number(form.quantity) });
      toast.success(`Refill recorded for ${refillTarget.name}.`);
      setRefillTarget(null);
      await Promise.all([stock.reload(), alerts.reload()]);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const submitAdjust = async () => {
    setBusy(true);
    try {
      await medicineService.adjust(adjustTarget.medicineId, { delta: Number(form.delta), note: form.note });
      toast.success("Stock adjusted and ledgered.");
      setAdjustTarget(null);
      await Promise.all([stock.reload(), alerts.reload()]);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  if (stock.loading && !stock.data) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Medicine stock</h2>
          <p className="mt-1 text-sm text-navy-500">
            Remaining quantity is derived from the stock ledger — a retried confirmation cannot subtract twice.
          </p>
        </div>
        {(alerts.data?.length ?? 0) > 0 && (
          <Badge tone="warning"><AlertTriangle size={12} /> {alerts.data.length} refill alert{alerts.data.length > 1 ? "s" : ""}</Badge>
        )}
      </div>

      {(alerts.data?.length ?? 0) > 0 && (
        <section className="card border-l-4 border-l-amber-500 p-5">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold text-navy-950">
            <AlertTriangle size={15} className="text-amber-600" /> Needs a refill soon
          </h3>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {alerts.data.map((a) => (
              <li key={a.medicineId} className="flex items-center gap-2.5 rounded-xl bg-amber-50/70 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-amber-950">{a.name}</p>
                  <p className="text-[11px] text-amber-700">
                    {a.remaining} {a.unit ?? ""} left{a.daysRemaining != null ? ` · ~${a.daysRemaining} days` : ""}
                  </p>
                </div>
                <button
                  onClick={() => { setRefillTarget(a); setForm({ quantity: 30, delta: -1, note: "" }); }}
                  className="btn-primary btn-sm shrink-0"
                >
                  <PackagePlus size={12} /> Refill
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stock.error ? (
        <div className="card"><ErrorState error={stock.error} onRetry={stock.reload} /></div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={Boxes} title="No stock to show" description="Add a medicine with an initial stock quantity and it will appear here."
            action={<Link to="/app/medicines/new" className="btn-primary btn-sm">Add medicine</Link>} />
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <StockRow
              key={row.medicineId}
              row={row}
              low={alertIds.has(row.medicineId) || row.isLowStock}
              timezone={timezone}
              expanded={expanded === row.medicineId}
              onToggle={() => setExpanded(expanded === row.medicineId ? null : row.medicineId)}
              onRefill={() => { setRefillTarget(row); setForm({ quantity: 30, delta: -1, note: "" }); }}
              onAdjust={() => { setAdjustTarget(row); setForm({ quantity: 30, delta: -1, note: "" }); }}
            />
          ))}
        </div>
      )}

      <Modal
        open={Boolean(refillTarget)} onClose={() => setRefillTarget(null)} size="sm"
        title={`Refill ${refillTarget?.name ?? ""}`}
        description={`Currently ${refillTarget?.remaining ?? "—"} ${refillTarget?.unit ?? ""} in stock.`}
        footer={<>
          <button className="btn-secondary" onClick={() => setRefillTarget(null)} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={submitRefill} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Add stock
          </button>
        </>}
      >
        <Field label="Units received" required>
          <Input type="number" min="1" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} autoFocus />
        </Field>
      </Modal>

      <Modal
        open={Boolean(adjustTarget)} onClose={() => setAdjustTarget(null)} size="sm"
        title={`Adjust ${adjustTarget?.name ?? ""}`}
        description="For damaged, expired or miscounted units. A reason is required and stays in the ledger."
        footer={<>
          <button className="btn-secondary" onClick={() => setAdjustTarget(null)} disabled={busy}>Cancel</button>
          <button className="btn-primary" onClick={submitAdjust} disabled={busy || !form.note.trim()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Save
          </button>
        </>}
      >
        <div className="space-y-4">
          <Field label="Change" required hint="Negative removes units, positive adds them.">
            <Input type="number" value={form.delta} onChange={(e) => setForm((f) => ({ ...f, delta: e.target.value }))} autoFocus />
          </Field>
          <Field label="Reason" required>
            <Textarea value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Packet damaged in transit." />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function StockRow({ row, low, timezone, expanded, onToggle, onRefill, onAdjust }) {
  const ledger = useAsync(
    () => (expanded ? medicineService.ledger(row.medicineId) : Promise.resolve([])),
    [expanded, row.medicineId],
    { enabled: expanded, initial: [] }
  );
  const pct = Math.min(100, Math.max(3, (row.remaining / Math.max(row.stockInitial + (row.added ?? 0), 1)) * 100));

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-[160px] flex-1">
          <div className="flex items-center gap-2">
            <Link to={`/app/medicines/${row.medicineId}`} className="text-[14px] font-semibold text-navy-950 hover:text-brand-700">{row.name}</Link>
            {low && <Badge tone="warning">low</Badge>}
          </div>
          <p className="text-[11.5px] text-navy-400">
            {row.dailyUsage ? `${row.dailyUsage}/day · ` : ""}
            {row.daysRemaining != null ? `~${row.daysRemaining} days left` : "usage unknown"}
          </p>
        </div>

        <div className="w-full max-w-[220px]">
          <div className="flex items-baseline justify-between text-[11px]">
            <span className="text-navy-400">{row.remaining} / {row.stockInitial + (row.added ?? 0)} {row.unit}</span>
            {row.refillBy && <span className="text-navy-400">by {formatDateOnly(row.refillBy)}</span>}
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-navy-100">
            <div className={`h-full rounded-full ${low ? "bg-amber-500" : "bg-gradient-to-r from-brand-500 to-cyanbrand-400"}`} style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={onRefill} className="btn-primary btn-sm"><PackagePlus size={13} /> Refill</button>
          <button onClick={onAdjust} className="btn-secondary btn-sm"><SlidersHorizontal size={13} /> Adjust</button>
          <button onClick={onToggle} className="rounded-lg p-2 text-navy-400 hover:bg-navy-50" aria-expanded={expanded} aria-label="Toggle ledger">
            <ChevronDown size={15} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-navy-900/[0.06] bg-[#fafcff] px-4 py-3">
          {ledger.loading ? <Skeleton className="h-14" /> : (ledger.data?.length ?? 0) === 0 ? (
            <p className="py-3 text-center text-[12px] text-navy-400">No stock movements recorded yet.</p>
          ) : (
            <ul className="divide-y divide-navy-900/[0.05]">
              {ledger.data.slice(0, 12).map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2">
                  <span className={`w-12 shrink-0 text-right text-[12px] font-bold ${e.delta > 0 ? "text-mint-600" : "text-navy-700"}`}>
                    {e.delta > 0 ? "+" : ""}{e.delta}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] capitalize text-navy-700">{e.reason.replace(/_/g, " ")}{e.note ? ` · ${e.note}` : ""}</span>
                  <span className="shrink-0 text-[11px] text-navy-400">{formatDateTime(e.createdAt, timezone)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
