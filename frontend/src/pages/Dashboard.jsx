import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BarChart3, Boxes, CalendarClock, CheckCircle2,
  HeartPulse, PillIcon, Plus, Sparkles,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useAsync } from "../hooks/useAsync.js";
import { scheduleService } from "../services/scheduleService.js";
import { medicineService } from "../services/medicineService.js";
import { reportService } from "../services/reportService.js";
import { healthService } from "../services/healthService.js";
import { DoseRow } from "../components/domain/DoseRow.jsx";
import { ProgressRing } from "../components/ui/ProgressRing.jsx";
import { EmptyState, ErrorState, Skeleton, SkeletonCard, Badge } from "../components/ui/Bits.jsx";
import { formatDateOnly, greetingFor, nowInTz, todayInTz, addDays, weekdayName, formatTime } from "../utils/datetime.js";
import CaregiverOverview from "./CaregiverOverview.jsx";

export default function Dashboard() {
  const { profile, timezone, isCaregiver } = useAuth();
  if (isCaregiver) return <CaregiverOverview />;
  return <PatientDashboard profile={profile} timezone={timezone} />;
}

function Stat({ icon: Icon, label, value, sub, tone = "brand", to }) {
  const tones = {
    brand: "from-brand-50 to-brand-100/40 text-brand-600",
    mint: "from-mint-500/10 to-mint-500/5 text-mint-600",
    amber: "from-amber-50 to-amber-100/40 text-amber-600",
    cyan: "from-cyanbrand-500/10 to-cyanbrand-500/5 text-cyanbrand-500",
  };
  const Wrapper = to ? Link : "div";
  return (
    <Wrapper to={to} className={`card card-hover block p-5 ${to ? "" : ""}`}>
      <div className="flex items-start justify-between">
        <span className={`grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br ring-1 ring-navy-900/[0.05] ${tones[tone]}`}>
          <Icon size={17} strokeWidth={2} />
        </span>
        {to && <ArrowUpRight size={15} className="text-navy-300" />}
      </div>
      <p className="mt-3.5 font-display text-[1.6rem] font-extrabold leading-none text-navy-950">{value}</p>
      <p className="mt-1.5 text-[12px] font-medium text-navy-500">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-navy-400">{sub}</p>}
    </Wrapper>
  );
}

function PatientDashboard({ profile, timezone }) {
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayInTz(timezone);
  const weekAgo = addDays(today, -6);
  const [busyId, setBusyId] = useState(null);

  const doses = useAsync(() => scheduleService.day({ date: today, days: 1 }), [today]);
  const report = useAsync(() => reportService.summary({ from: weekAgo, to: today }), [weekAgo, today]);
  const medicines = useAsync(() => medicineService.list(), []);
  const alerts = useAsync(() => reportService.refillAlerts(), []);
  const latest = useAsync(() => healthService.latest(), []);
  const upcoming = useAsync(() => scheduleService.upcoming({ withinMinutes: 720 }), [today]);

  const todayDoses = doses.data ?? [];
  const pending = todayDoses.filter((d) => d.status === "pending");
  const taken = todayDoses.filter((d) => d.status === "taken").length;
  const dueSoFar = todayDoses.filter(
    (d) => d.status !== "cancelled" && new Date(d.scheduledFor) <= new Date()
  );
  const progress = dueSoFar.length ? Math.round((taken / dueSoFar.length) * 100) : 0;

  const weekly = useMemo(
    () => (report.data?.weekly ?? []).map((w) => ({
      label: weekdayName(w.weekStart, "short").slice(0, 3),
      week: w.weekStart,
      rate: w.adherenceRate ?? 0,
      taken: w.taken,
      due: w.due,
    })),
    [report.data]
  );

  const onConfirm = async (dose, status) => {
    setBusyId(dose.id);
    try {
      const res = await scheduleService.confirm(dose.id, { status });
      toast.success(
        res.idempotent
          ? `${dose.medicineName} was already recorded as ${status}.`
          : `${dose.medicineName} marked ${status}.${res.stockDelta ? ` Stock ${res.stockDelta > 0 ? "+" : ""}${res.stockDelta}.` : ""}`
      );
      await Promise.all([doses.reload(), report.reload(), upcoming.reload(), alerts.reload()]);
    } catch (err) {
      if (err.isInvalidState) {
        toast.warning(err.message + " Open the Schedule page to correct it.", { title: "Already recorded" });
      } else {
        toast.error(err.message);
      }
    } finally {
      setBusyId(null);
    }
  };

  const loading = doses.loading && !doses.data;

  return (
    <div className="space-y-5">
      {/* greeting */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-600">
            {nowInTz(timezone)}
          </p>
          <h2 className="mt-1.5 font-display text-[1.65rem] font-extrabold tracking-tight text-navy-950 sm:text-[1.9rem]">
            {greetingFor(timezone)}, {profile?.fullName?.split(" ")[0]}
          </h2>
          <p className="mt-1 text-sm text-navy-500">
            {pending.length > 0
              ? `${pending.length} dose${pending.length > 1 ? "s" : ""} still to confirm today.`
              : todayDoses.length
                ? "Every dose scheduled for today is accounted for."
                : "No doses scheduled today."}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/schedule" className="btn-secondary">
            <CalendarClock size={15} /> Schedule
          </Link>
          <Link to="/app/medicines/new" className="btn-primary">
            <Plus size={15} /> Add medicine
          </Link>
        </div>
      </div>

      {/* stat row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={1} />)
        ) : (
          <>
            <Stat
              icon={CheckCircle2}
              tone="mint"
              label="Doses confirmed today"
              value={`${taken}/${todayDoses.filter((d) => d.status !== "cancelled").length}`}
              sub={pending.length ? `${pending.length} awaiting you` : "All clear"}
            />
            <Stat
              icon={BarChart3}
              label="7-day adherence"
              value={report.data?.totals?.adherenceRate != null ? `${report.data.totals.adherenceRate}%` : "—"}
              sub={report.data?.totals ? `${report.data.totals.taken} of ${report.data.totals.due} due doses` : "Not enough data yet"}
              to="/app/reports"
            />
            <Stat
              icon={PillIcon}
              tone="cyan"
              label="Active medicines"
              value={medicines.data?.filter((m) => m.isActive).length ?? "—"}
              sub="Across all timings"
              to="/app/medicines"
            />
            <Stat
              icon={Boxes}
              tone={(alerts.data?.length ?? 0) > 0 ? "amber" : "brand"}
              label="Refill alerts"
              value={alerts.data?.length ?? 0}
              sub={alerts.data?.length ? "Running low on stock" : "Stock is healthy"}
              to="/app/stock"
            />
          </>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        {/* today's doses */}
        <section className="card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-navy-950">Today&apos;s doses</h3>
              <p className="text-[12px] text-navy-400">{formatDateOnly(today)} · {timezone}</p>
            </div>
            <Link to="/app/schedule" className="text-[12px] font-semibold text-brand-600 hover:underline">Full schedule</Link>
          </div>

          <div className="mt-4">
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
            ) : doses.error ? (
              <ErrorState error={doses.error} onRetry={doses.reload} compact />
            ) : todayDoses.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="Nothing scheduled today"
                description="Add a medicine with at least one timing and it will appear here on its scheduled days."
                action={<Link to="/app/medicines/new" className="btn-primary btn-sm"><Plus size={14} /> Add medicine</Link>}
              />
            ) : (
              <div className="space-y-0.5">
                {todayDoses.map((d) => (
                  <DoseRow key={d.id} dose={d} timezone={timezone} busy={busyId === d.id}
                    onConfirm={onConfirm} onCorrect={() => navigate("/app/schedule")} />
                ))}
              </div>
            )}
          </div>

          <div className="mt-5 rounded-xl bg-[#f6f8fc] p-4">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-navy-700">Today&apos;s progress</span>
              <span className="font-semibold text-navy-500">{taken} of {dueSoFar.length} due confirmed</span>
            </div>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white ring-1 ring-navy-900/[0.05]">
              <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-cyanbrand-400 transition-all duration-700" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </section>

        {/* right column */}
        <div className="space-y-5">
          <section className="card relative overflow-hidden p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-navy-950">Adherence</h3>
              <Badge tone={((report.data?.totals?.adherenceRate ?? 0) >= 80) ? "success" : "warning"}>Last 7 days</Badge>
            </div>
            <div className="mt-4 flex items-center gap-5">
              <ProgressRing
                value={report.data?.totals?.adherenceRate ?? 0}
                size={104}
                stroke={9}
                sublabel="of due doses"
                tone={(report.data?.totals?.adherenceRate ?? 0) >= 80 ? "success" : "warning"}
              />
              <div className="min-w-0 flex-1 space-y-1.5 text-[12px]">
                {[
                  ["Taken", report.data?.totals?.taken, "text-mint-600"],
                  ["Skipped", report.data?.totals?.skipped, "text-amber-600"],
                  ["Missed", report.data?.totals?.missed, "text-red-600"],
                  ["Unconfirmed", report.data?.totals?.unconfirmed, "text-navy-500"],
                ].map(([k, v, c]) => (
                  <div key={k} className="flex items-center justify-between">
                    <span className="text-navy-500">{k}</span>
                    <span className={`font-semibold ${c}`}>{v ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-4 h-[86px]">
              {weekly.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly} margin={{ top: 4, right: 0, bottom: 0, left: -28 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f8" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94b3e0" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 9, fill: "#c3d4ee" }} axisLine={false} tickLine={false} domain={[0, 100]} />
                    <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e2eaf7", fontSize: 12 }} formatter={(v) => [`${v}%`, "Adherence"]} />
                    <Bar dataKey="rate" fill="#346ef7" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="grid h-full place-items-center text-[11px] text-navy-300">No completed weeks yet</p>
              )}
            </div>
          </section>

          {/* refill alerts */}
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-navy-950">Refill alerts</h3>
              <Link to="/app/stock" className="text-[12px] font-semibold text-brand-600 hover:underline">Manage</Link>
            </div>
            <div className="mt-3">
              {alerts.loading ? (
                <Skeleton className="h-12" />
              ) : (alerts.data?.length ?? 0) === 0 ? (
                <p className="flex items-center gap-2 rounded-xl bg-mint-500/[0.07] px-3 py-3 text-[12px] text-mint-700">
                  <CheckCircle2 size={15} /> Every medicine has enough stock for now.
                </p>
              ) : (
                <ul className="space-y-2">
                  {alerts.data.slice(0, 3).map((a) => (
                    <li key={a.medicineId} className="flex items-center gap-2.5 rounded-xl bg-amber-50/70 px-3 py-2.5">
                      <AlertTriangle size={14} className="shrink-0 text-amber-600" />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-amber-900">{a.name}</span>
                      <span className="shrink-0 text-[11px] font-semibold text-amber-700">{a.remaining} {a.unit ?? ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* health snapshot */}
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-navy-950">Health snapshot</h3>
              <Link to="/app/health" className="text-[12px] font-semibold text-brand-600 hover:underline">Open</Link>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[
                ["Blood pressure", latest.data?.blood_pressure ? `${latest.data.blood_pressure.valueNumeric}/${latest.data.blood_pressure.valueSecondary}` : "—", "mmHg"],
                ["Glucose", latest.data?.blood_glucose?.valueNumeric ?? "—", latest.data?.blood_glucose?.unit ?? "mg/dL"],
                ["Heart rate", latest.data?.heart_rate?.valueNumeric ?? "—", "bpm"],
                ["Weight", latest.data?.weight?.valueNumeric ?? "—", "kg"],
              ].map(([label, value, unit]) => (
                <div key={label} className="rounded-xl bg-[#f6f8fc] px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-navy-400">{label}</p>
                  <p className="mt-0.5 font-display text-[15px] font-bold text-navy-900">
                    {value} <span className="text-[10px] font-medium text-navy-400">{value !== "—" ? unit : ""}</span>
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10.5px] leading-relaxed text-navy-400">
              Recorded values only. MEDTRACK does not interpret or diagnose.
            </p>
          </section>
        </div>
      </div>

      {/* upcoming timeline */}
      <section className="card p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-navy-950">Next up</h3>
            <p className="text-[12px] text-navy-400">The next 12 hours of medication</p>
          </div>
          <Sparkles size={15} className="text-cyanbrand-500" />
        </div>
        <div className="mt-4">
          {upcoming.loading ? (
            <Skeleton className="h-16" />
          ) : (upcoming.data?.length ?? 0) === 0 ? (
            <EmptyState icon={HeartPulse} title="Nothing in the next 12 hours" description="Doses appear here as they approach their time." compact />
          ) : (
            <ol className="relative space-y-3 border-l border-dashed border-navy-200 pl-5">
              {upcoming.data.slice(0, 6).map((d) => (
                <li key={d.id} className="relative">
                  <span className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                    d.status === "pending" ? (d.isOverdue ? "bg-red-500" : "bg-brand-500") : "bg-mint-500"
                  }`} />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-[13px] font-semibold text-navy-900">{d.medicineName}</span>
                    <span className="text-[11.5px] text-navy-400">{d.slotLabel} · {formatTime(d.scheduledFor, timezone)}</span>
                    {d.isOverdue && d.status === "pending" && <Badge tone="danger">overdue</Badge>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
