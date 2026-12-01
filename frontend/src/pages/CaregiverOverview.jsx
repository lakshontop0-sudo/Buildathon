import { useEffect, useState } from "react";
import { Activity, CalendarClock, Check, HeartPulse, Info, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useAsync } from "../hooks/useAsync.js";
import { caregiverService } from "../services/caregiverService.js";
import { DoseRow } from "../components/domain/DoseRow.jsx";
import { Badge, EmptyState, ErrorState, Skeleton } from "../components/ui/Bits.jsx";
import { formatDate, formatDateTime, todayInTz } from "../utils/datetime.js";

export default function CaregiverOverview() {
  const { profile, timezone } = useAuth();
  const toast = useToast();
  const today = todayInTz(timezone);
  const [selected, setSelected] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const patients = useAsync(() => caregiverService.patients(), []);
  const list = patients.data ?? [];

  useEffect(() => {
    if (!selected && list.length) setSelected(list[0].patient.id);
  }, [list, selected]);

  const schedule = useAsync(
    () => (selected ? caregiverService.schedule(selected, { date: today }) : Promise.resolve([])),
    [selected, today],
    { enabled: Boolean(selected), initial: [] }
  );

  const activity = useAsync(() => caregiverService.activity({ limit: 12 }), [selected]);

  const onConfirm = async (dose, status) => {
    setBusyId(dose.id);
    try {
      const res = await caregiverService.confirm(dose.id, { status });
      toast.success(res.idempotent ? "That dose was already recorded." : `${dose.medicineName} marked ${status}.`);
      await Promise.all([schedule.reload(), activity.reload()]);
    } catch (err) {
      toast.error(err.isForbidden ? "You no longer have access to this patient." : err.message);
    } finally {
      setBusyId(null);
    }
  };

  if (patients.loading) {
    return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-40" /></div>;
  }
  if (patients.error) return <ErrorState error={patients.error} onRetry={patients.reload} />;

  if (list.length === 0) {
    return (
      <div className="space-y-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">Caregiver workspace</p>
          <h2 className="mt-1.5 font-display text-[1.65rem] font-extrabold tracking-tight text-navy-950">Hello, {profile?.fullName?.split(" ")[0]}</h2>
          <p className="mt-1 text-sm text-navy-500">You are signed in as a caregiver.</p>
        </div>
        <div className="card p-2">
          <EmptyState
            icon={Users}
            title="No patients assigned to you yet"
            description="A patient adds you by email from their Family access page. Until that assignment is active, the API returns 403 for every patient — this is not a bug, it is the access rule."
          />
        </div>
        <div className="flex items-start gap-2.5 rounded-xl bg-brand-50/70 px-4 py-3.5 text-[12.5px] leading-relaxed text-brand-800 ring-1 ring-brand-100">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span>
            Ask the patient to open <strong>Family access</strong> in their account and add your caregiver profile id:{" "}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11.5px]">{profile?.id}</code>
          </span>
        </div>
      </div>
    );
  }

  const current = list.find((p) => p.patient.id === selected) ?? list[0];
  const doses = schedule.data ?? [];
  const pending = doses.filter((d) => d.status === "pending");

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">Caregiver workspace</p>
        <h2 className="mt-1.5 font-display text-[1.65rem] font-extrabold tracking-tight text-navy-950">
          {pending.length > 0 ? `${pending.length} dose${pending.length > 1 ? "s" : ""} need attention` : "Everything is confirmed today"}
        </h2>
        <p className="mt-1 text-sm text-navy-500">{formatDate(new Date().toISOString(), timezone)} · {timezone}</p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.45fr]">
        <section className="card p-5">
          <h3 className="text-[15px] font-semibold text-navy-950">Your patients</h3>
          <p className="text-[12px] text-navy-400">Active assignments only</p>
          <ul className="mt-3 space-y-2">
            {list.map(({ patient, relationship, canConfirm, assignedAt }) => (
              <li key={patient.id}>
                <button
                  onClick={() => setSelected(patient.id)}
                  className={`w-full rounded-xl p-3 text-left transition-all ${
                    selected === patient.id ? "bg-brand-50 ring-1 ring-brand-500/40" : "bg-[#f6f8fc] hover:bg-navy-50"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-cyanbrand-400 text-xs font-bold text-white">
                      {patient.fullName?.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-navy-950">{patient.fullName}</p>
                      <p className="truncate text-[11px] text-navy-400">
                        {relationship ?? "Caregiver"} · since {formatDate(assignedAt, patient.timezone, { weekday: false })}
                      </p>
                    </div>
                    <Badge tone={canConfirm ? "success" : "neutral"}>{canConfirm ? "can confirm" : "view only"}</Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-navy-950">{current?.patient.fullName}&apos;s doses</h3>
              <p className="text-[12px] text-navy-400">Today · {current?.patient.timezone}</p>
            </div>
            <CalendarClock size={16} className="text-navy-300" />
          </div>

          <div className="mt-4">
            {schedule.loading ? (
              <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
            ) : schedule.error ? (
              <ErrorState
                error={schedule.error.isForbidden
                  ? { message: "You don't have access to this patient. Your assignment may have been revoked." }
                  : schedule.error}
                onRetry={schedule.reload}
                compact
              />
            ) : doses.length === 0 ? (
              <EmptyState icon={HeartPulse} title="No doses today" description="Nothing is scheduled for this patient today." compact />
            ) : (
              <div className="space-y-0.5">
                {doses.map((d) => (
                  <DoseRow
                    key={d.id}
                    dose={d}
                    timezone={current?.patient.timezone}
                    busy={busyId === d.id}
                    onConfirm={current?.canConfirm ? onConfirm : () => toast.warning("You have view-only access to this patient.")}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="card p-5">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-navy-300" />
          <h3 className="text-[15px] font-semibold text-navy-950">Recent caregiver activity</h3>
        </div>
        <div className="mt-3">
          {activity.loading ? (
            <Skeleton className="h-16" />
          ) : (activity.data?.length ?? 0) === 0 ? (
            <EmptyState icon={Activity} title="Nothing yet" description="Confirmations you make and escalations you receive will appear here." compact />
          ) : (
            <ul className="divide-y divide-navy-900/[0.06]">
              {activity.data.map((a, i) => (
                <li key={`${a.type}-${i}`} className="flex items-center gap-3 py-2.5">
                  <span className={`grid h-7 w-7 place-items-center rounded-lg ${a.type === "dose_confirmation" ? "bg-mint-500/10 text-mint-600" : "bg-amber-500/10 text-amber-600"}`}>
                    {a.type === "dose_confirmation" ? <Check size={13} /> : <Info size={13} />}
                  </span>
                  <p className="min-w-0 flex-1 truncate text-[12.5px] text-navy-700">
                    {a.type === "dose_confirmation"
                      ? `${a.medicineName ?? "Dose"} ${a.status ?? "confirmed"}`
                      : `Escalation: ${a.reason ?? "dose overdue"}`}
                  </p>
                  <span className="shrink-0 text-[11px] text-navy-400">{formatDateTime(a.at, timezone)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
