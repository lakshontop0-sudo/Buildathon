import { useMemo, useState } from "react";
import { BarChart3, Boxes, Download, Info, TrendingUp } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useAsync } from "../hooks/useAsync.js";
import { reportService } from "../services/reportService.js";
import { useAuth } from "../context/AuthContext.jsx";
import { Badge, EmptyState, ErrorState, PageSkeleton, Skeleton } from "../components/ui/Bits.jsx";
import { ProgressRing } from "../components/ui/ProgressRing.jsx";
import { addDays, formatDateOnly, todayInTz, weekdayName } from "../utils/datetime.js";

const PRESETS = [
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
];

export default function Reports() {
  const { timezone } = useAuth();
  const today = todayInTz(timezone);
  const [preset, setPreset] = useState("7");
  const [range, setRange] = useState({ from: addDays(today, -6), to: today });

  const report = useAsync(() => reportService.summary({ from: range.from, to: range.to }), [range.from, range.to]);
  const alerts = useAsync(() => reportService.refillAlerts(), []);

  const applyPreset = (p) => {
    setPreset(p);
    const days = Number(p);
    setRange({ from: addDays(today, -(days - 1)), to: today });
  };

  const data = report.data;
  const weekly = useMemo(
    () => (data?.weekly ?? []).map((w) => ({
      label: `${weekdayName(w.weekStart).slice(0, 3)} ${formatDateOnly(w.weekStart, { year: false })}`,
      adherence: w.adherenceRate ?? 0,
      taken: w.taken, skipped: w.skipped, missed: w.missed, unconfirmed: w.unconfirmed, cancelled: w.cancelled,
    })),
    [data]
  );

  const donut = useMemo(() => {
    const t = data?.totals;
    if (!t) return [];
    return [
      { name: "Taken", value: t.taken, color: "#10b981" },
      { name: "Skipped", value: t.skipped, color: "#f59e0b" },
      { name: "Missed", value: t.missed, color: "#ef4444" },
      { name: "Unconfirmed", value: t.unconfirmed, color: "#94b3e0" },
      { name: "Cancelled", value: t.cancelled, color: "#e2eaf7" },
    ].filter((s) => s.value > 0);
  }, [data]);

  const exportCsv = () => {
    const rows = [
      ["Medicine", "Due", "Taken", "Skipped", "Missed", "Unconfirmed", "Cancelled", "Adherence %"],
      ...(data?.byMedicine ?? []).map((m) => [m.name, m.due, m.taken, m.skipped, m.missed, m.unconfirmed, m.cancelled, m.adherenceRate ?? ""]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `medtrack-adherence-${range.from}-to-${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (report.loading && !report.data) return <PageSkeleton />;
  if (report.error) return <div className="card"><ErrorState error={report.error} onRetry={report.reload} /></div>;

  const t = data?.totals;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Reports &amp; analytics</h2>
          <p className="mt-1 text-sm text-navy-500">
            {formatDateOnly(range.from)} – {formatDateOnly(range.to)} · computed in {data?.timezone ?? timezone}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-white p-1 shadow-soft ring-1 ring-navy-900/[0.06]">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => applyPreset(p.id)}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${preset === p.id ? "bg-navy-950 text-white" : "text-navy-500 hover:bg-navy-50"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button onClick={exportCsv} className="btn-secondary btn-sm"><Download size={13} /> CSV</button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Adherence", t?.adherenceRate != null ? `${t.adherenceRate}%` : "—", "taken ÷ due", "brand"],
          ["Doses due", t?.due ?? 0, "past their time", "cyan"],
          ["Taken", t?.taken ?? 0, `${t?.skipped ?? 0} skipped · ${t?.missed ?? 0} missed`, "mint"],
          ["Unconfirmed", t?.unconfirmed ?? 0, `${t?.cancelled ?? 0} cancelled`, "amber"],
        ].map(([label, value, sub, tone]) => (
          <div key={label} className="card p-5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">{label}</p>
            <p className={`mt-2 font-display text-[1.7rem] font-extrabold leading-none ${
              tone === "mint" ? "text-mint-600" : tone === "amber" ? "text-amber-600" : "text-navy-950"
            }`}>{value}</p>
            <p className="mt-1.5 text-[11.5px] text-navy-400">{sub}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-navy-950">Weekly adherence</h3>
            <span className="text-[11px] text-navy-400">ISO weeks, Monday start</span>
          </div>
          <div className="mt-4 h-[240px]">
            {weekly.length === 0 ? (
              <EmptyState icon={BarChart3} title="No completed doses in this range" compact />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly} margin={{ top: 6, right: 6, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f8" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94b3e0" }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 9, fill: "#c3d4ee" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e2eaf7", fontSize: 12 }} formatter={(v, n) => [n === "adherence" ? `${v}%` : v, n]} />
                  <Bar dataKey="adherence" name="Adherence" radius={[5, 5, 0, 0]} maxBarSize={40}>
                    {weekly.map((w, i) => (
                      <Cell key={i} fill={w.adherence >= 80 ? "#10b981" : w.adherence >= 60 ? "#f59e0b" : "#ef4444"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="card p-5">
          <h3 className="text-[15px] font-semibold text-navy-950">Dose outcomes</h3>
          {donut.length === 0 ? (
            <EmptyState icon={BarChart3} title="Nothing to count yet" compact />
          ) : (
            <div className="mt-2 h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={donut} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={2}>
                    {donut.map((s) => <Cell key={s.name} fill={s.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e2eaf7", fontSize: 12 }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-1 text-[11px] leading-relaxed text-navy-400">
            A corrected dose counts once — only its current row. Cancelled doses never count as missed.
          </p>
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-navy-900/[0.06] px-5 py-4">
          <h3 className="text-[15px] font-semibold text-navy-950">Per medicine</h3>
        </div>
        {(data?.byMedicine ?? []).length === 0 ? (
          <EmptyState icon={TrendingUp} title="No medicines reported" compact />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[640px]">
              <thead className="bg-navy-50/50">
                <tr><th>Medicine</th><th>Due</th><th>Taken</th><th>Skipped</th><th>Missed</th><th>Adherence</th></tr>
              </thead>
              <tbody>
                {data.byMedicine.map((m) => (
                  <tr key={m.medicineId} className="hover:bg-navy-50/40">
                    <td className="text-[12.5px] font-medium text-navy-900">{m.name}</td>
                    <td className="text-[12.5px] text-navy-600">{m.due}</td>
                    <td className="text-[12.5px] text-mint-600">{m.taken}</td>
                    <td className="text-[12.5px] text-amber-600">{m.skipped}</td>
                    <td className="text-[12.5px] text-red-600">{m.missed}</td>
                    <td>
                      {m.adherenceRate == null ? <span className="text-[12px] text-navy-300">—</span> : (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-navy-100">
                            <div className={`h-full rounded-full ${m.adherenceRate >= 80 ? "bg-mint-500" : m.adherenceRate >= 60 ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${m.adherenceRate}%` }} />
                          </div>
                          <span className="text-[12px] font-semibold text-navy-700">{m.adherenceRate}%</span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950"><Boxes size={15} className="text-navy-300" /> Stock summary</h3>
          <div className="mt-3 space-y-2">
            {(data?.stock ?? []).length === 0 ? <EmptyState icon={Boxes} title="No stock data" compact /> : data.stock.map((s) => (
              <div key={s.medicineId} className="flex items-center gap-3 rounded-xl bg-[#f6f8fc] px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-medium text-navy-900">{s.name}</p>
                  <p className="text-[11px] text-navy-400">{s.remaining} {s.unit} · {s.daysRemaining != null ? `~${s.daysRemaining} days` : "usage unknown"}</p>
                </div>
                {s.isLowStock ? <Badge tone="warning">low</Badge> : <Badge tone="success">ok</Badge>}
              </div>
            ))}
          </div>
        </section>

        <section className="card p-5">
          <h3 className="text-[15px] font-semibold text-navy-950">Refill alerts</h3>
          <div className="mt-3">
            {(alerts.data ?? []).length === 0 ? (
              <p className="rounded-xl bg-mint-500/[0.07] px-3 py-3 text-[12.5px] text-mint-700">Nothing needs a refill right now.</p>
            ) : (
              <ul className="space-y-2">
                {alerts.data.map((a) => (
                  <li key={a.medicineId} className="flex items-center gap-2.5 rounded-xl bg-amber-50/70 px-3 py-2.5">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-amber-900">{a.name}</span>
                    <span className="text-[11px] font-semibold text-amber-700">{a.remaining} {a.unit} left</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-navy-50 px-3 py-2.5 text-[11px] leading-relaxed text-navy-500">
            <Info size={13} className="mt-0.5 shrink-0" />
            <span>
              These numbers come straight from <code className="font-mono">GET /api/reports</code>. If a screen disagrees
              with this page, the backend is right and the screen is wrong.
            </span>
          </p>
        </section>
      </div>
    </div>
  );
}
