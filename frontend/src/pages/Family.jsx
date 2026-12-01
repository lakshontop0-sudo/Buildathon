import { useState } from "react";
import { AlertTriangle, Loader2, Mail, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { caregiverService } from "../services/caregiverService.js";
import { Badge } from "../components/ui/Bits.jsx";
import { Modal } from "../components/ui/Modal.jsx";
import { Field, Input, Select } from "../components/ui/Field.jsx";

export default function Family() {
  const { profile } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ caregiverId: "", relationship: "", canConfirm: true });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeId, setRevokeId] = useState("");
  const [revoking, setRevoking] = useState(false);

  const invite = async (e) => {
    e.preventDefault();
    if (!form.caregiverId.trim()) { setErrors({ caregiverId: "A caregiver profile id is required." }); return; }
    setSaving(true);
    try {
      const res = await caregiverService.assign({
        patientId: profile.id,
        caregiverId: form.caregiverId.trim(),
        relationship: form.relationship.trim() || undefined,
        canConfirm: form.canConfirm,
      });
      setCreated(res.assignment ?? res);
      toast.success("Caregiver access granted.");
      setForm({ caregiverId: "", relationship: "", canConfirm: true });
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const revoke = async () => {
    if (!revokeId.trim()) return;
    setRevoking(true);
    try {
      await caregiverService.revoke(revokeId.trim());
      toast.success("Assignment revoked. Access ends on the caregiver's next request.");
      setRevokeOpen(false);
      setRevokeId("");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Family access</h2>
        <p className="mt-1 text-sm text-navy-500">
          Grant a family member access to your medication schedule. They see only you, and only while this
          assignment is active.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <section className="card p-5">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950"><UserPlus size={15} className="text-navy-300" /> Add a caregiver</h3>
          <p className="mt-1 text-[12px] text-navy-400">
            A caregiver signs up first and shares their profile id with you.
          </p>

          <form onSubmit={invite} className="mt-4 space-y-4">
            <Field label="Caregiver profile id" htmlFor="caregiverId" error={errors.caregiverId} required
              hint="A uuid, from the caregiver's own Settings page.">
              <Input id="caregiverId" value={form.caregiverId} onChange={(e) => { setForm((f) => ({ ...f, caregiverId: e.target.value })); setErrors({}); }}
                placeholder="00000000-0000-4000-8000-000000000000" error={errors.caregiverId} className="font-mono text-[12.5px]" />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Relationship" htmlFor="relationship" hint="Optional — e.g. daughter.">
                <Input id="relationship" value={form.relationship} onChange={(e) => setForm((f) => ({ ...f, relationship: e.target.value }))} placeholder="Daughter" />
              </Field>
              <Field label="May confirm doses" htmlFor="canConfirm">
                <Select id="canConfirm" value={String(form.canConfirm)} onChange={(e) => setForm((f) => ({ ...f, canConfirm: e.target.value === "true" }))}>
                  <option value="true">Yes, they can confirm doses</option>
                  <option value="false">No, view only</option>
                </Select>
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#f6f8fc] px-3.5 py-3">
              <p className="text-[11.5px] leading-relaxed text-navy-500">
                Your profile id: <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-navy-700">{profile?.id}</code>
              </p>
              <button type="button" onClick={() => navigator.clipboard?.writeText(profile?.id ?? "")} className="btn-ghost btn-sm shrink-0">
                Copy
              </button>
            </div>

            <button type="submit" className="btn-primary w-full" disabled={saving}>
              {saving ? <><Loader2 size={15} className="animate-spin" /> Granting…</> : <><ShieldCheck size={15} /> Grant access</>}
            </button>
          </form>

          {created && (
            <div className="mt-4 rounded-xl bg-mint-500/[0.08] px-4 py-3 ring-1 ring-mint-500/20">
              <p className="text-[12.5px] font-semibold text-mint-800">Access granted</p>
              <p className="mt-1 font-mono text-[11px] text-mint-700">assignment {created.id}</p>
              <p className="mt-1 text-[11px] text-mint-700">Keep this id — revoking needs it.</p>
            </div>
          )}
        </section>

        <div className="space-y-5">
          <section className="card p-5">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950"><Users size={15} className="text-navy-300" /> Current caregivers</h3>
            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-3.5 py-3">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="text-[12px] font-semibold text-amber-900">The API cannot list your assignments yet</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-amber-800">
                  <code className="font-mono">POST /api/caregiver/assignments</code> exists but there is no
                  <code className="ml-1 font-mono">GET</code> counterpart. Rather than invent a list, this screen shows
                  none — it is logged as a missing endpoint for the backend.
                </p>
              </div>
            </div>
            <button onClick={() => setRevokeOpen(true)} className="btn-secondary btn-sm mt-3 w-full">
              <Trash2 size={13} /> Revoke an assignment by id
            </button>
          </section>

          <section className="card p-5">
            <h3 className="text-[15px] font-semibold text-navy-950">How access works</h3>
            <ul className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-navy-600">
              <li className="flex gap-2"><Badge tone="brand">1</Badge> A caregiver account starts with no access at all.</li>
              <li className="flex gap-2"><Badge tone="brand">2</Badge> This assignment is what grants it — nothing else does.</li>
              <li className="flex gap-2"><Badge tone="brand">3</Badge> Every confirmation they make records their role on the dose.</li>
              <li className="flex gap-2"><Badge tone="brand">4</Badge> Revoking ends access on their very next request.</li>
            </ul>
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-navy-50 px-3 py-2 text-[11px] leading-relaxed text-navy-500">
              <Mail size={12} className="mt-0.5 shrink-0" />
              Inviting by email is not implemented in the backend yet; sharing the profile id is the working path today.
            </p>
          </section>
        </div>
      </div>

      <Modal
        open={revokeOpen} onClose={() => setRevokeOpen(false)} size="sm"
        title="Revoke caregiver access"
        description="Paste the assignment id that was returned when access was granted."
        footer={<>
          <button className="btn-secondary" onClick={() => setRevokeOpen(false)} disabled={revoking}>Cancel</button>
          <button className="btn-danger" onClick={revoke} disabled={revoking || !revokeId.trim()}>
            {revoking ? <Loader2 size={14} className="animate-spin" /> : null} Revoke access
          </button>
        </>}
      >
        <Field label="Assignment id" required>
          <Input value={revokeId} onChange={(e) => setRevokeId(e.target.value)} placeholder="assignment uuid" className="font-mono text-[12.5px]" autoFocus />
        </Field>
      </Modal>
    </div>
  );
}
