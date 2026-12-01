import { useMemo, useState } from "react";
import {
  Activity, Droplet, HeartPulse, Loader2, Plus, Scale, Stethoscope, Thermometer, Wind, NotebookPen,
} from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAsync } from "../hooks/useAsync.js";
import { healthService } from "../services/healthService.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { EmptyState, ErrorState, PageSkeleton, Skeleton } from "../components/ui/Bits.jsx";
import { Modal } from "../components/ui/Modal.jsx";
import { Field, Input, Select, Textarea } from "../components/ui/Field.jsx";
import { formatDate, formatDateTime, addDays, todayInTz, dayRangeUtc } from "../utils/datetime.js";

const METRICS = {
  blood_pressure: { label: "Blood pressure", unit: "mmHg", icon: Activity, color: "#346ef7" },
  blood_glucose: { label: "Blood glucose", unit: "mg/dL", icon: Droplet, color: "#22a8d6" },
  heart_rate: { label: "Heart rate", unit: "bpm", icon: HeartPulse, color: "#ef5a6f" },
  body_temperature: { label: "Temperature", unit: "°C", icon: Thermometer, color: "#f59e0b" },
  weight: { label: "Weight", unit: "kg", icon: Scale, color: "#10b981" },
  symptom: { label: "Symptoms", unit: "severity", icon: Stethoscope, color: "#8b5cf6" },
  observation: { label: "Observations", unit: "", icon: NotebookPen, color: "#64748b" },
};

const RECORD_TYPES = [
  { value: "blood_pressure", label: "Blood pressure" },
  { value: "blood_glucose", label: "Blood glucose" },
  { value: "heart_rate", label: "Heart rate" },
  { value: "body_temperature", label: "Body temperature" },
  { value: "weight", label: "Weight" },
  { value: "symptom", label: "Symptom" },
  { value: "observation", label: "Observation" },
];

export default function Health() {
  const { timezone } = useAuth();
  const toast = useToast();
  const today = todayInTz(timezone);
  const [range, setRange] = useState({ from: addDays(today, -29), to: today });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ recordType: "blood_pressure", value: "", secondary: "", unit: "", severity: 3, note: "" });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const latest = useAsync(() => healthService.latest(), []);
  const records = useAsync(() => {
    // Send exact instants: `to` is exclusive in the API, so a bare date would
    // exclude the whole of the last day.
    const { from, to } = dayRangeUtc(range.from, range.to, timezone);
    return healthService.list({ from, to, limit: 200 });
  }, [range.from, range.to, timezone]);

  const rows = records.data ?? [];

  const series = useMemo(() => {
    const out = {};
    rows.forEach((r) => {
      if (r.recordType === "blood_pressure") {
        (out.blood_pressure ??= []).push({
          at: r.measuredAt, v: r.valueNumeric, s: r.valueSecondary,
        });
      } else if (["blood_glucose", "heart_rate", "body_temperature", "weight"].includes(r.recordType)) {
        (out[r.recordType] ??= []).push({ at: r.measuredAt, v: r.valueNumeric });
      }
    });
    Object.values(out).forEach((arr) => arr.sort((a, b) => new Date(a.at) - new Date(b.at)));
    return out;
  }, [rows]);

  const create = async () => {
    const next = {};
    if (form.recordType === "blood_pressure") {
      if (!form.value) next.value = "Systolic is required.";
      if (!form.secondary) next.secondary = "Diastolic is required.";
    } else if (form.recordType === "symptom") {
      if (!form.note.trim()) next.note = "Describe the symptom.";
    } else if (form.recordType === "observation") {
      if (!form.note.trim()) next.note = "Write what you observed.";
    } else if (!form.value) {
      next.value = "A value is required.";
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const payload = { recordType: form.recordType };
      if (form.recordType === "blood_pressure") {
        payload.systolic = Number(form.value);
        payload.diastolic = Number(form.secondary);
      } else if (form.recordType === "symptom") {
        payload.severity = Number(form.severity);
        payload.note = form.note.trim();
      } else if (form.recordType === "observation") {
        payload.note = form.note.trim();
      } else {
        payload.value = Number(form.value);
        if (form.unit) payload.unit = form.unit;
      }
      if ((form.recordType === "blood_pressure" || form.recordType === "blood_glucose") && form.note.trim()) {
        payload.note = form.note.trim();
      }
      await healthService.create(payload);
      toast.success("Reading recorded.");
      setOpen(false);
      setForm({ recordType: "blood_pressure", value: "", secondary: "", unit: "", severity: 3, note: "" });
      await Promise.all([latest.reload(), records.reload()]);
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (records.loading && !records.data) return <PageSkeleton />;

  const metricCards = ["blood_pressure", "blood_glucose", "heart_rate", "weight"].map((key) => {
    const m = METRICS[key];
    const rec = latest.data?.[key];
    const value = key === "blood_pressure"
      ? (rec ? `${rec.valueNumeric}/${rec.valueSecondary}` : "—")
      : (rec?.valueNumeric ?? "—");
    return { key, ...m, value, at: rec?.measuredAt };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Health records</h2>
          <p className="mt-1 text-sm text-navy-500">Measured values, recorded plainly. No interpretation, no diagnosis.</p>
        </div>
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={15} /> Add reading</button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {latest.loading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />) : metricCards.map(({ key, label, unit, icon: Icon, value, at }) => (
          <div key={key} className="card p-5">
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f6f8fc] text-navy-500 ring-1 ring-navy-900/[0.05]"><Icon size={16} /></span>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-navy-300">latest</span>
            </div>
            <p className="mt-3 font-display text-[1.5rem] font-extrabold leading-none text-navy-950">
              {value} <span className="text-[11px] font-medium text-navy-400">{value !== "—" ? unit : ""}</span>
            </p>
            <p className="mt-1.5 text-[11.5px] text-navy-400">{label}{at ? ` · ${formatDate(at, timezone, { weekday: false })}` : ""}</p>
          </div>
        ))}
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-3.5">
        <Field label="From" className="w-[150px]">
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="input py-1.5 text-[12.5px]" />
        </Field>
        <Field label="To" className="w-[150px]">
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="input py-1.5 text-[12.5px]" />
        </Field>
        <p className="ml-auto text-[11.5px] text-navy-400">{rows.length} record{rows.length === 1 ? "" : "s"} in range</p>
      </div>

      {records.error ? (
        <div className="card"><ErrorState error={records.error} onRetry={records.reload} /></div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={HeartPulse} title="No readings in this range"
            description="Record a blood pressure, glucose, heart rate, temperature or weight reading to start the chart."
            action={<button onClick={() => setOpen(true)} className="btn-primary btn-sm"><Plus size={13} /> Add reading</button>} />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {["blood_pressure", "blood_glucose", "heart_rate", "weight"].map((key) => {
            const data = series[key];
            if (!data?.length) return null;
            const m = METRICS[key];
            return (
              <section key={key} className="card p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-navy-950">{m.label}</h3>
                  <span className="text-[11px] text-navy-400">{data.length} readings</span>
                </div>
                <div className="mt-4 h-[170px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eef2f8" vertical={false} />
                      <XAxis dataKey="at" tickFormatter={(v) => formatDate(v, timezone, { weekday: false, year: false })} tick={{ fontSize: 9, fill: "#94b3e0" }} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tick={{ fontSize: 9, fill: "#c3d4ee" }} axisLine={false} tickLine={false} domain={["auto", "auto"]} />
                      <Tooltip
                        labelFormatter={(v) => formatDateTime(v, timezone)}
                        contentStyle={{ borderRadius: 10, border: "1px solid #e2eaf7", fontSize: 12 }}
                      />
                      {key === "blood_pressure" && <Line type="monotone" dataKey="s" name="Diastolic" stroke="#94b3e0" strokeWidth={2} dot={false} />}
                      <Line type="monotone" dataKey="v" name={key === "blood_pressure" ? "Systolic" : m.label} stroke={m.color} strokeWidth={2.4} dot={{ r: 2.5 }} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <section className="card overflow-hidden">
        <div className="border-b border-navy-900/[0.06] px-5 py-4">
          <h3 className="text-[15px] font-semibold text-navy-950">All records</h3>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={NotebookPen} title="Nothing recorded yet" compact />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[620px]">
              <thead className="bg-navy-50/50">
                <tr><th>Recorded</th><th>Type</th><th>Value</th><th>Note</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const m = METRICS[r.recordType];
                  const value = r.recordType === "blood_pressure"
                    ? `${r.valueNumeric}/${r.valueSecondary} mmHg`
                    : r.recordType === "symptom"
                      ? `severity ${r.severity}/5`
                      : r.valueNumeric != null
                        ? `${r.valueNumeric} ${r.unit ?? m?.unit ?? ""}`
                        : "—";
                  return (
                    <tr key={r.id} className="hover:bg-navy-50/40">
                      <td className="whitespace-nowrap text-[12.5px] text-navy-600">{formatDateTime(r.measuredAt, timezone)}</td>
                      <td className="text-[12.5px] font-medium text-navy-900">{m?.label ?? r.recordType}</td>
                      <td className="text-[12.5px] font-semibold text-navy-800">{value}</td>
                      <td className="max-w-[280px] truncate text-[12px] text-navy-500">{r.note || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 rounded-xl bg-navy-50 px-4 py-3 text-[11.5px] leading-relaxed text-navy-500">
        <Wind size={13} className="mt-0.5 shrink-0" />
        MEDTRACK stores the numbers you enter and shows them back to you. It does not diagnose, score or advise on
        treatment — talk to a clinician about what a reading means.
      </p>

      {/* add record */}
      <Modal
        open={open} onClose={() => setOpen(false)} title="Add a health reading"
        description="Only plausible values are accepted: the API validates ranges (e.g. systolic 50–300)."
        footer={<>
          <button className="btn-secondary" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
          <button className="btn-primary" onClick={create} disabled={saving}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : null} Save reading
          </button>
        </>}
      >
        <div className="space-y-4">
          <Field label="Type" required>
            <Select value={form.recordType} onChange={(e) => { setForm((f) => ({ ...f, recordType: e.target.value, value: "", secondary: "", note: "" })); setErrors({}); }}>
              {RECORD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </Field>

          {form.recordType === "blood_pressure" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Systolic" error={errors.value} required>
                <Input type="number" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} placeholder="128" error={errors.value} />
              </Field>
              <Field label="Diastolic" error={errors.secondary} required>
                <Input type="number" value={form.secondary} onChange={(e) => setForm((f) => ({ ...f, secondary: e.target.value }))} placeholder="82" error={errors.secondary} />
              </Field>
            </div>
          ) : form.recordType === "symptom" ? (
            <Field label="Severity (1–5)" required>
              <Select value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} — {["very mild", "mild", "moderate", "strong", "severe"][n - 1]}</option>)}
              </Select>
            </Field>
          ) : form.recordType !== "observation" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Value" error={errors.value} required>
                <Input type="number" step="0.1" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} error={errors.value} />
              </Field>
              <Field label="Unit" hint={`Default: ${METRICS[form.recordType]?.unit ?? "—"}`}>
                <Input value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} placeholder={METRICS[form.recordType]?.unit ?? ""} />
              </Field>
            </div>
          ) : null}

          <Field
            label={form.recordType === "observation" || form.recordType === "symptom" ? "Description" : "Note"}
            error={errors.note}
            required={form.recordType === "observation" || form.recordType === "symptom"}
          >
            <Textarea
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder={form.recordType === "symptom" ? "Headache since this morning, behind the eyes." : "After breakfast, seated."}
              error={errors.note}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
