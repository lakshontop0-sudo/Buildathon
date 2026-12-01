import { useState } from "react";
import { CalendarDays, FileText, Loader2, Plus, Stethoscope, Trash2 } from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { prescriptionService } from "../services/prescriptionService.js";
import { medicineService } from "../services/medicineService.js";
import { useToast } from "../context/ToastContext.jsx";
import { Badge, EmptyState, ErrorState, PageSkeleton } from "../components/ui/Bits.jsx";
import { ConfirmDialog, Modal } from "../components/ui/Modal.jsx";
import { Field, Input, Select, Textarea } from "../components/ui/Field.jsx";
import { formatDateOnly, todayInTz } from "../utils/datetime.js";

export default function Prescriptions() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({
    doctorName: "", hospital: "", prescriptionDate: todayInTz("Asia/Kolkata"), notes: "", medicineId: "",
  });

  const list = useAsync(() => prescriptionService.list(), []);
  const medicines = useAsync(() => medicineService.list({ includeInactive: true }), []);

  const rows = list.data ?? [];
  const medName = (id) => medicines.data?.find((m) => m.id === id)?.name;

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!form.prescriptionDate) next.prescriptionDate = "Pick the date written on the prescription.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      await prescriptionService.create({
        doctorName: form.doctorName.trim() || undefined,
        hospital: form.hospital.trim() || undefined,
        prescriptionDate: form.prescriptionDate,
        notes: form.notes.trim() || undefined,
        medicineId: form.medicineId || undefined,
      });
      toast.success("Prescription recorded.");
      setOpen(false);
      setForm({ doctorName: "", hospital: "", prescriptionDate: todayInTz("Asia/Kolkata"), notes: "", medicineId: "" });
      list.reload();
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await prescriptionService.remove(toDelete.id);
      toast.success("Prescription removed.");
      setToDelete(null);
      list.reload();
    } catch (err) { toast.error(err.message); } finally { setDeleting(false); }
  };

  if (list.loading && !list.data) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Prescriptions</h2>
          <p className="mt-1 text-sm text-navy-500">
            Who prescribed what, and when — kept next to the medicines they belong to.
          </p>
        </div>
        <button onClick={() => setOpen(true)} className="btn-primary"><Plus size={15} /> Add prescription</button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl bg-brand-50/70 px-4 py-3 text-[12px] leading-relaxed text-brand-900 ring-1 ring-brand-100">
        <FileText size={14} className="mt-0.5 shrink-0" />
        <span>
          These are the prescription <strong>records</strong>. Attaching the scanned paper needs object storage
          (Supabase Storage bucket + signed URLs), which is not wired yet — so nothing here pretends to hold a file.
        </span>
      </div>

      {list.error ? (
        <div className="card"><ErrorState error={list.error} onRetry={list.reload} /></div>
      ) : rows.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FileText}
            title="No prescriptions recorded"
            description="Add the doctor, the date and optionally the medicine it covers — it becomes part of the patient's history."
            action={<button onClick={() => setOpen(true)} className="btn-primary btn-sm"><Plus size={13} /> Add prescription</button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((p) => (
            <article key={p.id} className="card card-hover p-5">
              <div className="flex items-start justify-between gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-cyanbrand-500/10 text-brand-600 ring-1 ring-brand-500/10">
                  <Stethoscope size={18} />
                </span>
                <button
                  onClick={() => setToDelete(p)}
                  className="rounded-lg p-1.5 text-navy-300 transition-colors hover:bg-red-50 hover:text-red-600"
                  aria-label="Delete prescription"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <p className="mt-3 text-[14px] font-semibold text-navy-950">{p.doctorName ?? "Prescription"}</p>
              {p.hospital && <p className="text-[12px] text-navy-500">{p.hospital}</p>}
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-navy-500">
                <CalendarDays size={13} className="text-navy-400" /> {formatDateOnly(p.prescriptionDate)}
              </p>
              {p.medicineId && medName(p.medicineId) && (
                <div className="mt-2"><Badge tone="brand">{medName(p.medicineId)}</Badge></div>
              )}
              {p.notes && (
                <p className="mt-3 rounded-lg bg-[#f6f8fc] px-3 py-2 text-[12px] leading-relaxed text-navy-600">{p.notes}</p>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal
        open={open} onClose={() => setOpen(false)} title="Add a prescription"
        description="Only what you enter is stored — no file is uploaded."
        footer={<>
          <button className="btn-secondary" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : null} Save prescription
          </button>
        </>}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Doctor" htmlFor="doctorName" error={errors.doctorName}>
            <Input id="doctorName" value={form.doctorName} onChange={(e) => setForm((f) => ({ ...f, doctorName: e.target.value }))} placeholder="Dr. Fictional" autoFocus />
          </Field>
          <Field label="Hospital / clinic" htmlFor="hospital">
            <Input id="hospital" value={form.hospital} onChange={(e) => setForm((f) => ({ ...f, hospital: e.target.value }))} placeholder="Example General" />
          </Field>
          <Field label="Date written" htmlFor="prescriptionDate" error={errors.prescriptionDate} required>
            <Input id="prescriptionDate" type="date" value={form.prescriptionDate} onChange={(e) => setForm((f) => ({ ...f, prescriptionDate: e.target.value }))} />
          </Field>
          <Field label="For medicine" htmlFor="medicineId" hint="Optional — links it to a medicine.">
            <Select id="medicineId" value={form.medicineId} onChange={(e) => setForm((f) => ({ ...f, medicineId: e.target.value }))}>
              <option value="">Not linked</option>
              {(medicines.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Notes" htmlFor="notes" className="sm:col-span-2" hint="Dosage as written, follow-up date, anything the doctor said.">
            <Textarea id="notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="1-0-1 after food for 30 days. Review in 4 weeks." />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(toDelete)} onClose={() => setToDelete(null)} onConfirm={remove} busy={deleting}
        title="Delete this prescription?"
        message="The record is removed. The medicines and dose history it referred to are not affected."
        confirmLabel="Delete record"
      />
    </div>
  );
}
