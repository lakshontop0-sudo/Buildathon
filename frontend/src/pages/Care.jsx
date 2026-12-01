import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, HeartPulse, Users } from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { caregiverService } from "../services/caregiverService.js";
import { DoseRow } from "../components/domain/DoseRow.jsx";
import { Badge, EmptyState, ErrorState, PageSkeleton, Skeleton } from "../components/ui/Bits.jsx";
import { addDays, formatDateOnly, todayInTz } from "../utils/datetime.js";

export default function Care() {
  const { timezone } = useAuth();
  const toast = useToast();
  const today = todayInTz(timezone);
  const [selected, setSelected] = useState(null);
  const [date, setDate] = useState(today);
  const [busyId, setBusyId] = useState(null);

  const patients = useAsync(() => caregiverService.patients(), []);
  const list = patients.data ?? [];

  useEffect(() => { if (!selected && list.length) setSelected(list[0].patient.id); }, [list, selected]);

  const schedule = useAsync(
    () => (selected ? caregiverService.schedule(selected, { date }) : Promise.resolve([])),
    [selected, date],
    { enabled: Boolean(selected), initial: [] }
  );

  if (patients.loading) return <PageSkeleton />;
  if (patients.error) return <div className="card"><ErrorState error={patients.error} onRetry={patients.reload} /></div>;

  if (list.length === 0) {
    return (
      <div className="card">
        <EmptyState icon={Users} title="No patients assigned"
          description="A patient must add you from their Family access page before you can see their schedule. Until then the API returns 403 for every patient — by design." />
      </div>
    );
  }

  const current = list.find((p) => p.patient.id === selected) ?? list[0];
  const doses = schedule.data ?? [];

  const onConfirm = async (dose, status) => {
    setBusyId(dose.id);
    try {
      const res = await caregiverService.confirm(dose.id, { status });
      toast.success(res.idempotent ? "Already recorded — nothing changed." : `${dose.medicineName} marked ${status}.`);
      schedule.reload();
    } catch (err) {
      toast.error(err.isForbidden ? "You no longer have access to this patient." : err.message);
    } finally { setBusyId(null); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">My patients</h2>
        <p className="mt-1 text-sm text-navy-500">Only patients with an active assignment appear here.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <section className="card p-4">
          <h3 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-navy-400">Assigned</h3>
          <ul className="mt-2 space-y-1.5">
            {list.map(({ patient, relationship, canConfirm, assignedAt }) => (
              <li key={patient.id}>
                <button onClick={() => setSelected(patient.id)}
                  className={`w-full rounded-xl p-3 text-left transition-all ${selected === patient.id ? "bg-brand-50 ring-1 ring-brand-500/40" : "hover:bg-navy-50"}`}>
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-cyanbrand-400 text-[11px] font-bold text-white">
                      {patient.fullName?.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-navy-950">{patient.fullName}</p>
                      <p className="truncate text-[10.5px] text-navy-400">{relationship ?? "caregiver"} · {formatDateOnly(assignedAt.slice(0, 10))}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <Badge tone={canConfirm ? "success" : "neutral"}>{canConfirm ? "confirm" : "view only"}</Badge>
                    <Badge tone="info">{patient.timezone}</Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-navy-950">{current?.patient.fullName}&apos;s schedule</h3>
              <p className="text-[12px] text-navy-400">{formatDateOnly(date)} · {current?.patient.timezone}</p>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setDate(addDays(date, -1))} className="rounded-lg p-2 text-navy-500 hover:bg-navy-50" aria-label="Previous day"><ChevronLeft size={16} /></button>
              <button onClick={() => setDate(today)} className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold ${date === today ? "bg-brand-50 text-brand-700" : "text-navy-500 hover:bg-navy-50"}`}>Today</button>
              <button onClick={() => setDate(addDays(date, 1))} className="rounded-lg p-2 text-navy-500 hover:bg-navy-50" aria-label="Next day"><ChevronRight size={16} /></button>
            </div>
          </div>

          <div className="mt-4">
            {schedule.loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
            ) : schedule.error ? (
              <ErrorState
                error={schedule.error.isForbidden
                  ? { message: "You don't have access to this patient. Your assignment may have been revoked." }
                  : schedule.error}
                onRetry={schedule.reload} compact
              />
            ) : doses.length === 0 ? (
              <EmptyState icon={CalendarDays} title="Nothing scheduled" description="This patient has no doses on this day." compact />
            ) : (
              <div className="space-y-0.5">
                {doses.map((d) => (
                  <DoseRow key={d.id} dose={d} timezone={current?.patient.timezone} busy={busyId === d.id}
                    onConfirm={current?.canConfirm ? onConfirm : () => toast.warning("You have view-only access.")} />
                ))}
              </div>
            )}
          </div>

          <p className="mt-4 flex items-start gap-2 rounded-xl bg-navy-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-navy-500">
            <HeartPulse size={13} className="mt-0.5 shrink-0" />
            Confirmations you make are recorded with your caregiver id, so the patient can see who confirmed what.
          </p>
        </section>
      </div>
    </div>
  );
}
