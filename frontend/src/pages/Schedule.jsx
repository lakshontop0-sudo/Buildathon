import { useMemo, useState } from "react";
import {
  CalendarDays, ChevronLeft, ChevronRight, Clock, Loader2, History as HistoryIcon, Info, LayoutGrid, ListFilter,
} from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { scheduleService } from "../services/scheduleService.js";
import { DoseRow } from "../components/domain/DoseRow.jsx";
import { DoseBadge, EmptyState, ErrorState, Skeleton } from "../components/ui/Bits.jsx";
import { Modal } from "../components/ui/Modal.jsx";
import { Field, Select, Textarea } from "../components/ui/Field.jsx";
import {
  addDays, dayRangeUtc, formatDate, formatDateOnly, formatDateTime, formatTime, startOfWeek, todayInTz, weekdayName,
} from "../utils/datetime.js";

const TABS = [
  { id: "day", label: "Day", icon: CalendarDays },
  { id: "week", label: "Week", icon: LayoutGrid },
  { id: "history", label: "History", icon: HistoryIcon },
];

export default function Schedule() {
  const { timezone } = useAuth();
  const toast = useToast();
  const today = todayInTz(timezone);

  const [tab, setTab] = useState("day");
  const [date, setDate] = useState(today);
  const [busyId, setBusyId] = useState(null);
  const [correcting, setCorrecting] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);
  const [correctForm, setCorrectForm] = useState({ status: "taken", reason: "" });
  const [saving, setSaving] = useState(false);

  const weekStart = startOfWeek(date);
  const rangeStart = tab === "week" ? weekStart : date;
  const days = tab === "week" ? 7 : 1;

  const data = useAsync(
    () => scheduleService.day({ date: rangeStart, days }),
    [rangeStart, days, tab]
  );

  const doses = data.data ?? [];
  const daysList = useMemo(
    () => Array.from({ length: days }).map((_, i) => addDays(rangeStart, i)),
    [rangeStart, days]
  );

  const confirm = async (dose, status) => {
    setBusyId(dose.id);
    try {
      const res = await scheduleService.confirm(dose.id, { status });
      if (res.idempotent) toast.info(`${dose.medicineName} was already recorded as ${status} — nothing changed.`);
      else toast.success(`${dose.medicineName} recorded as ${status}.${res.stockDelta != null ? ` Stock ${res.stockDelta > 0 ? "+" : ""}${res.stockDelta}.` : ""}`);
      data.reload();
    } catch (err) {
      if (err.isInvalidState) {
        // The API refuses a second confirmation with a different status.
        // Offer the append-only correction flow instead of silently overwriting.
        setCorrecting(dose);
        setCorrectForm({ status: status === "skipped" ? "skipped" : "taken", reason: "" });
        toast.warning("This dose is already recorded — confirm the correction to change it.", { title: "Already recorded" });
      } else {
        toast.error(err.message);
      }
    } finally {
      setBusyId(null);
    }
  };

  const submitCorrection = async () => {
    if (!correctForm.reason.trim()) return;
    setSaving(true);
    try {
      const res = await scheduleService.correct(correcting.id, {
        status: correctForm.status,
        reason: correctForm.reason.trim(),
      });
      toast.success(`Corrected to ${correctForm.status}. The previous record is kept as history.`);
      setCorrecting(null);
      await data.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (dose) => {
    setHistoryOf({ dose, rows: null });
    try {
      const rows = await scheduleService.historyOfDose(dose.id);
      setHistoryOf({ dose, rows });
    } catch (err) {
      setHistoryOf({ dose, rows: [], error: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Medication schedule</h2>
          <p className="mt-1 text-sm text-navy-500">
            Generated from your active schedule versions · {timezone}
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-xl bg-white p-1 shadow-soft ring-1 ring-navy-900/[0.06]">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                tab === id ? "bg-navy-950 text-white" : "text-navy-500 hover:bg-navy-50"
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {tab !== "history" ? (
        <>
          <div className="card flex flex-wrap items-center gap-3 p-3.5">
            <div className="flex items-center gap-1">
              <button onClick={() => setDate(addDays(date, tab === "week" ? -7 : -1))} className="rounded-lg p-2 text-navy-500 hover:bg-navy-50" aria-label="Previous">
                <ChevronLeft size={16} />
              </button>
              <button onClick={() => setDate(today)} className={`rounded-lg px-3 py-1.5 text-[12.5px] font-semibold ${date === today ? "bg-brand-50 text-brand-700" : "text-navy-500 hover:bg-navy-50"}`}>
                Today
              </button>
              <button onClick={() => setDate(addDays(date, tab === "week" ? 7 : 1))} className="rounded-lg p-2 text-navy-500 hover:bg-navy-50" aria-label="Next">
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="h-6 w-px bg-navy-200/70" />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="input w-auto py-1.5 text-[12.5px]"
              aria-label="Choose date"
            />
            <p className="text-[12.5px] font-medium text-navy-600">
              {tab === "week"
                ? `${formatDateOnly(weekStart)} – ${formatDateOnly(addDays(weekStart, 6))}`
                : formatDate(`${date}T12:00:00Z`, timezone, { weekday: "long" })}
            </p>
            <div className="ml-auto flex items-center gap-3 text-[11.5px] text-navy-400">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-mint-500" /> taken</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-brand-500" /> pending</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" /> overdue</span>
            </div>
          </div>

          {data.loading ? (
            <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
          ) : data.error ? (
            <div className="card"><ErrorState error={data.error} onRetry={data.reload} /></div>
          ) : doses.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={CalendarDays}
                title={tab === "week" ? "Nothing scheduled this week" : "Nothing scheduled for this day"}
                description="Doses appear once a medicine has a timing that applies to the day."
              />
            </div>
          ) : tab === "day" ? (
            <section className="card p-5">
              <div className="space-y-0.5">
                {doses.map((d) => (
                  <DoseRow
                    key={d.id} dose={d} timezone={timezone} busy={busyId === d.id}
                    onConfirm={confirm}
                    onCorrect={(dose) => { setCorrecting(dose); setCorrectForm({ status: dose.status === "taken" ? "skipped" : "taken", reason: "" }); }}
                    onHistory={openHistory}
                  />
                ))}
              </div>
            </section>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
              {daysList.map((day) => {
                const dayDoses = doses.filter((d) => d.localDate === day);
                const isToday = day === today;
                return (
                  <div key={day} className={`card p-3 ${isToday ? "ring-2 ring-brand-500/40" : ""}`}>
                    <div className="flex items-baseline justify-between">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">{weekdayName(day)}</p>
                      <p className={`font-display text-[15px] font-bold ${isToday ? "text-brand-600" : "text-navy-800"}`}>
                        {Number(day.slice(-2))}
                      </p>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {dayDoses.length === 0 ? (
                        <p className="py-3 text-center text-[11px] text-navy-300">—</p>
                      ) : (
                        dayDoses.map((d) => (
                          <button
                            key={d.id}
                            onClick={() => { setDate(d.localDate); setTab("day"); }}
                            className="w-full rounded-lg bg-[#f6f8fc] px-2 py-1.5 text-left transition-colors hover:bg-navy-50"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                d.status === "taken" ? "bg-mint-500"
                                : d.status === "missed" ? "bg-red-500"
                                : d.status === "skipped" ? "bg-amber-500"
                                : d.isOverdue ? "bg-red-400" : "bg-brand-500"
                              }`} />
                              <span className="truncate text-[11.5px] font-medium text-navy-800">{d.medicineName}</span>
                            </div>
                            <p className="mt-0.5 pl-3 text-[10.5px] text-navy-400">{formatTime(d.scheduledFor, timezone)}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <HistoryTab timezone={timezone} today={today} onOpenHistory={openHistory} />
      )}

      {/* correction */}
      <Modal
        open={Boolean(correcting)} onClose={() => setCorrecting(null)}
        title="Correct a recorded dose"
        description={correcting ? `${correcting.medicineName} · ${formatDateTime(correcting.scheduledFor, timezone)}` : ""}
        size="sm"
        footer={<>
          <button className="btn-secondary" onClick={() => setCorrecting(null)} disabled={saving}>Cancel</button>
          <button className="btn-primary" onClick={submitCorrection} disabled={saving || !correctForm.reason.trim()}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : null} Save correction
          </button>
        </>}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl bg-brand-50/70 px-3.5 py-3 text-[12px] leading-relaxed text-brand-800">
            <Info size={14} className="mt-0.5 shrink-0" />
            <span>
              Corrections never overwrite the old record. The previous status is kept as <strong>superseded</strong>, and
              the stock movement adjusts by the difference only.
            </span>
          </div>
          <Field label="Correct status to" required>
            <Select value={correctForm.status} onChange={(e) => setCorrectForm((f) => ({ ...f, status: e.target.value }))}>
              <option value="taken">Taken</option>
              <option value="skipped">Skipped</option>
            </Select>
          </Field>
          <Field label="Reason" required hint="Kept with the record, so the history explains itself later.">
            <Textarea
              value={correctForm.reason}
              onChange={(e) => setCorrectForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Marked skipped by mistake — took it at 9:10 after breakfast."
              autoFocus
            />
          </Field>
        </div>
      </Modal>

      {/* dose history */}
      <Modal
        open={Boolean(historyOf)} onClose={() => setHistoryOf(null)}
        title="Dose history"
        description={historyOf ? `${historyOf.dose.medicineName} · ${formatDateTime(historyOf.dose.scheduledFor, timezone)}` : ""}
        size="md"
      >
        {!historyOf?.rows ? (
          <div className="space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        ) : historyOf.rows.length === 0 ? (
          <EmptyState icon={Clock} title="No history for this dose" compact />
        ) : (
          <ol className="relative space-y-4 border-l border-dashed border-navy-200 pl-5">
            {historyOf.rows.map((r) => (
              <li key={r.id} className="relative">
                <span className="absolute -left-[26px] top-2 h-2.5 w-2.5 rounded-full bg-brand-500 ring-4 ring-white" />
                <div className="flex flex-wrap items-center gap-2">
                  <DoseBadge status={r.status} />
                  {r.isCurrent
                    ? <span className="chip bg-brand-500/10 text-brand-600 ring-brand-500/20">current</span>
                    : <span className="chip bg-navy-100 text-navy-500 ring-navy-900/10">superseded</span>}
                  <span className="text-[11.5px] text-navy-400">{r.confirmedAt ? formatDateTime(r.confirmedAt, timezone) : "not confirmed"}</span>
                </div>
                <p className="mt-1 text-[12px] text-navy-600">
                  {r.confirmedRole ? `By ${r.confirmedRole}` : "No actor recorded"}
                  {r.note ? ` · ${r.note}` : ""}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Modal>
    </div>
  );
}

function HistoryTab({ timezone, today, onOpenHistory }) {
  const [range, setRange] = useState({ from: addDays(today, -13), to: today });
  const [status, setStatus] = useState("all");

  const { data, loading, error, reload } = useAsync(() => {
    const { from, to } = dayRangeUtc(range.from, range.to, timezone);
    return scheduleService.history({ from, to, status: status === "all" ? undefined : status });
  }, [range.from, range.to, status, timezone]);

  const rows = data ?? [];

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-3.5">
        <Field label="From" className="w-[150px]">
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="input py-1.5 text-[12.5px]" />
        </Field>
        <Field label="To" className="w-[150px]">
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="input py-1.5 text-[12.5px]" />
        </Field>
        <Field label="Status" className="w-[150px]">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="py-1.5 text-[12.5px]">
            <option value="all">All statuses</option>
            {["taken", "skipped", "missed", "pending", "cancelled"].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </Field>
        <div className="ml-auto flex items-center gap-1.5 text-[11.5px] text-navy-400">
          <ListFilter size={13} /> {rows.length} record{rows.length === 1 ? "" : "s"}
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : rows.length === 0 ? (
          <EmptyState icon={HistoryIcon} title="No records in this range" description="Try a wider date range or a different status." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[640px]">
              <thead className="bg-navy-50/50">
                <tr>
                  <th>When</th><th>Medicine</th><th>Slot</th><th>Status</th><th>Confirmed by</th><th className="text-right">History</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="hover:bg-navy-50/40">
                    <td className="whitespace-nowrap text-[12.5px] text-navy-700">{formatDateTime(d.scheduledFor, timezone)}</td>
                    <td className="text-[12.5px] font-medium text-navy-900">{d.medicineName}</td>
                    <td className="text-[12px] text-navy-500">{d.slotLabel ?? "—"}</td>
                    <td><DoseBadge status={d.status} /></td>
                    <td className="text-[12px] capitalize text-navy-500">{d.confirmedRole ?? "—"}</td>
                    <td className="text-right">
                      <button onClick={() => onOpenHistory(d)} className="btn-ghost btn-sm"><Clock size={12} /> View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
