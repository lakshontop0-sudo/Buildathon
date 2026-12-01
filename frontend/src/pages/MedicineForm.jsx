import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, Clock, Loader2, Plus, Trash2 } from "lucide-react";
import { Field, Input, Select, Textarea } from "../components/ui/Field.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useAsync } from "../hooks/useAsync.js";
import { medicineService } from "../services/medicineService.js";
import { ErrorState, Skeleton } from "../components/ui/Bits.jsx";
import { todayInTz } from "../utils/datetime.js";

const FORMS = ["tablet", "capsule", "liquid", "injection", "inhaler", "topical", "other"];
const UNITS = ["tablet", "capsule", "ml", "dose", "puff", "drop", "unit"];
const DAYS = [
  { v: 1, l: "Mon" }, { v: 2, l: "Tue" }, { v: 3, l: "Wed" }, { v: 4, l: "Thu" },
  { v: 5, l: "Fri" }, { v: 6, l: "Sat" }, { v: 0, l: "Sun" },
];

const emptyTiming = () => ({ slotLabel: "Morning", timeOfDay: "08:00", daysOfWeek: [0, 1, 2, 3, 4, 5, 6], quantity: 1 });

export default function MedicineForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const welcome = params.get("welcome") === "1";

  const existing = useAsync(() => (isEdit ? medicineService.get(id) : Promise.resolve(null)), [id], { enabled: isEdit });

  const [form, setForm] = useState({
    name: "", form: "tablet", strength: "", instructions: "",
    startDate: todayInTz("Asia/Kolkata"), endDate: "",
    stockInitial: 30, stockUnit: "tablet", lowStockThreshold: 8, refillLeadDays: 3,
  });
  const [timings, setTimings] = useState([emptyTiming()]);
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const d = existing.data;
    if (!isEdit || !d?.medicine) return;
    const m = d.medicine;
    setForm({
      name: m.name ?? "", form: m.form ?? "tablet", strength: m.strength ?? "",
      instructions: m.instructions ?? "", startDate: m.startDate ?? "",
      endDate: m.endDate ?? "", stockInitial: m.stockInitial ?? 0,
      stockUnit: m.stockUnit ?? "tablet", lowStockThreshold: m.lowStockThreshold ?? 0,
      refillLeadDays: m.refillLeadDays ?? 0,
    });
    if (d.timings?.length) {
      setTimings(d.timings.map((t) => ({
        slotLabel: t.slotLabel ?? "", timeOfDay: t.timeOfDay, daysOfWeek: t.daysOfWeek, quantity: t.quantity,
      })));
    }
  }, [existing.data, isEdit]);

  const set = (k) => (e) => {
    const v = e?.target ? e.target.value : e;
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const setTiming = (i, patch) => setTimings((t) => t.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  const addTiming = () => setTimings((t) => [...t, { ...emptyTiming(), slotLabel: "", timeOfDay: "12:00" }]);
  const removeTiming = (i) => setTimings((t) => (t.length > 1 ? t.filter((_, idx) => idx !== i) : t));

  const toggleDay = (i, day) => {
    setTimings((t) => t.map((row, idx) => {
      if (idx !== i) return row;
      const has = row.daysOfWeek.includes(day);
      const next = has ? row.daysOfWeek.filter((d) => d !== day) : [...row.daysOfWeek, day];
      return { ...row, daysOfWeek: next.length ? next.sort((a, b) => a - b) : row.daysOfWeek };
    }));
  };

  const dosesPerDay = useMemo(
    () => timings.reduce((sum, t) => sum + (t.daysOfWeek.length === 7 ? 1 : t.daysOfWeek.length / 7), 0),
    [timings]
  );
  const daysOfSupply = dosesPerDay > 0 ? Math.floor(Number(form.stockInitial || 0) / dosesPerDay) : null;

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = "A medicine needs a name.";
    if (!form.startDate) next.startDate = "Pick the date this medicine starts.";
    if (form.endDate && form.startDate && form.endDate < form.startDate) next.endDate = "The end date cannot be before the start date.";
    if (Number(form.stockInitial) < 0) next.stockInitial = "Stock cannot be negative.";
    timings.forEach((t, i) => {
      if (!t.timeOfDay) next[`timing-${i}`] = "Choose a time.";
      if (!t.daysOfWeek.length) next[`timing-${i}`] = "Pick at least one day.";
      if (Number(t.quantity) <= 0) next[`timing-${i}`] = "Quantity must be at least 1.";
    });
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setBanner("");
    if (!validate()) return;
    setSaving(true);
    try {
      // Optional text fields are OMITTED when empty, never sent as null: the
      // backend's zod schemas accept `undefined` but reject an explicit null
      // ("Expected string, received null").
      const payload = {
        name: form.name.trim(),
        form: form.form,
        startDate: form.startDate,
        stockInitial: Number(form.stockInitial),
        stockUnit: form.stockUnit,
        lowStockThreshold: Number(form.lowStockThreshold),
        refillLeadDays: Number(form.refillLeadDays),
        timings: timings.map((t) => ({
          timeOfDay: t.timeOfDay,
          daysOfWeek: [...t.daysOfWeek].sort(),
          quantity: Number(t.quantity),
          ...(t.slotLabel?.trim() ? { slotLabel: t.slotLabel.trim() } : {}),
        })),
      };
      if (form.strength.trim()) payload.strength = form.strength.trim();
      if (form.instructions.trim()) payload.instructions = form.instructions.trim();
      if (form.endDate) payload.endDate = form.endDate;

      if (isEdit) {
        const res = await medicineService.update(id, payload);
        toast.success(`Saved. Schedule version ${res.schedule?.version ?? "new"} is now active.`);
        navigate(`/app/medicines/${id}`);
      } else {
        const res = await medicineService.create(payload);
        toast.success(`${payload.name} added — its schedule is live.`);
        navigate(`/app/medicines/${res.medicine.id}`);
      }
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      setBanner(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (isEdit && existing.loading) {
    return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-96" /></div>;
  }
  if (isEdit && existing.error) {
    return (
      <div className="card">
        <ErrorState error={existing.error} onRetry={existing.reload} />
        <div className="pb-6 text-center"><Link to="/app/medicines" className="link text-sm">Back to medicines</Link></div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link to="/app/medicines" className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-400 hover:text-navy-700">
          <ArrowLeft size={13} /> Medicines
        </Link>
        <h2 className="mt-2 font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">
          {isEdit ? `Edit ${form.name || "medicine"}` : welcome ? "Add your first medicine" : "Add a medicine"}
        </h2>
        <p className="mt-1 text-sm text-navy-500">
          {isEdit
            ? "Changing the timings closes the current schedule version and starts a new one. Recorded doses are never touched."
            : "Details, stock and at least one timing. The daily schedule is generated from these."}
        </p>
      </div>

      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {banner && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-red-100">
            <AlertCircle size={16} className="mt-0.5 shrink-0" /><span>{banner}</span>
          </div>
        )}

        <section className="card p-5">
          <h3 className="text-[15px] font-semibold text-navy-950">Medicine</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="name" error={errors.name} required className="sm:col-span-2">
              <Input id="name" value={form.name} onChange={set("name")} placeholder="Metformin" error={errors.name} autoFocus />
            </Field>
            <Field label="Form" htmlFor="form" error={errors.form}>
              <Select id="form" value={form.form} onChange={set("form")}>
                {FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </Field>
            <Field label="Strength" htmlFor="strength" error={errors.strength} hint="As printed on the pack, e.g. 500 mg.">
              <Input id="strength" value={form.strength} onChange={set("strength")} placeholder="500 mg" error={errors.strength} />
            </Field>
            <Field label="Instructions" htmlFor="instructions" error={errors.instructions} className="sm:col-span-2">
              <Textarea id="instructions" value={form.instructions} onChange={set("instructions")} placeholder="Take with food, avoid alcohol…" />
            </Field>
            <Field label="Start date" htmlFor="startDate" error={errors.startDate} required>
              <Input id="startDate" type="date" value={form.startDate} onChange={set("startDate")} error={errors.startDate} />
            </Field>
            <Field label="End date" htmlFor="endDate" error={errors.endDate} hint="Leave empty for an ongoing medicine.">
              <Input id="endDate" type="date" value={form.endDate} onChange={set("endDate")} error={errors.endDate} />
            </Field>
          </div>
        </section>

        <section className="card p-5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-navy-950">Stock</h3>
              <p className="text-[12px] text-navy-400">Stock moves only when a dose is taken — never from a simple edit.</p>
            </div>
            {daysOfSupply != null && (
              <span className="chip bg-brand-500/10 text-brand-600 ring-brand-500/20">≈ {daysOfSupply} days of supply</span>
            )}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Initial stock" htmlFor="stockInitial" error={errors.stockInitial}>
              <Input id="stockInitial" type="number" min="0" value={form.stockInitial} onChange={set("stockInitial")} error={errors.stockInitial} />
            </Field>
            <Field label="Stock unit" htmlFor="stockUnit">
              <Select id="stockUnit" value={form.stockUnit} onChange={set("stockUnit")}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </Field>
            <Field label="Low-stock threshold" htmlFor="lowStockThreshold" hint="Alert below this.">
              <Input id="lowStockThreshold" type="number" min="0" value={form.lowStockThreshold} onChange={set("lowStockThreshold")} />
            </Field>
            <Field label="Refill lead days" htmlFor="refillLeadDays" hint="Warn this many days early.">
              <Input id="refillLeadDays" type="number" min="0" value={form.refillLeadDays} onChange={set("refillLeadDays")} />
            </Field>
          </div>
        </section>

        <section className="card p-5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-navy-950">Timings</h3>
              <p className="text-[12px] text-navy-400">Each timing is a local wall-clock time in the patient&apos;s timezone.</p>
            </div>
            <button type="button" onClick={addTiming} className="btn-secondary btn-sm"><Plus size={14} /> Add timing</button>
          </div>

          <div className="mt-4 space-y-3">
            {timings.map((t, i) => (
              <div key={i} className="rounded-xl bg-[#f6f8fc] p-3.5 ring-1 ring-navy-900/[0.05]">
                <div className="flex flex-wrap items-end gap-2.5">
                  <Field label="Label" className="w-[130px]">
                    <Input value={t.slotLabel} onChange={(e) => setTiming(i, { slotLabel: e.target.value })} placeholder="Morning" aria-label={`Timing ${i + 1} label`} />
                  </Field>
                  <Field label="Time" className="w-[130px]">
                    <div className="relative">
                      <Clock size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-navy-300" />
                      <Input type="time" value={t.timeOfDay} onChange={(e) => setTiming(i, { timeOfDay: e.target.value })} className="pl-8" aria-label={`Timing ${i + 1} time`} />
                    </div>
                  </Field>
                  <Field label="Quantity" className="w-[110px]">
                    <Input type="number" min="1" value={t.quantity} onChange={(e) => setTiming(i, { quantity: e.target.value })} aria-label={`Timing ${i + 1} quantity`} />
                  </Field>
                  <button
                    type="button" onClick={() => removeTiming(i)} disabled={timings.length === 1}
                    className="mb-0.5 rounded-lg p-2 text-navy-300 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                    aria-label={`Remove timing ${i + 1}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DAYS.map((d) => {
                    const on = t.daysOfWeek.includes(d.v);
                    return (
                      <button
                        key={d.v}
                        type="button"
                        onClick={() => toggleDay(i, d.v)}
                        aria-pressed={on}
                        className={`h-8 w-11 rounded-lg text-[11.5px] font-semibold transition-all ${
                          on ? "bg-navy-950 text-white shadow-sm" : "bg-white text-navy-400 ring-1 ring-navy-200 hover:text-navy-700"
                        }`}
                      >
                        {d.l}
                      </button>
                    );
                  })}
                </div>
                {errors[`timing-${i}`] && (
                  <p className="mt-2 flex items-center gap-1 text-xs font-medium text-red-600">
                    <AlertCircle size={12} /> {errors[`timing-${i}`]}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        <div className="flex items-center justify-end gap-2">
          <Link to={isEdit ? `/app/medicines/${id}` : "/app/medicines"} className="btn-secondary">Cancel</Link>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? <><Loader2 size={15} className="animate-spin" /> Saving…</> : isEdit ? "Save changes" : "Add medicine"}
          </button>
        </div>
      </form>
    </div>
  );
}
