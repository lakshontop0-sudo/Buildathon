import { useEffect, useState } from "react";
import { Check, Copy, Download, Globe2, KeyRound, Loader2, LogOut, Save, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useNavigate } from "react-router-dom";
import { Badge } from "../components/ui/Bits.jsx";
import { readSession } from "../services/api.js";
import { extrasService } from "../services/extrasService.js";
import { formatDateTime } from "../utils/datetime.js";
import { Field, Input, Select } from "../components/ui/Field.jsx";

const TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Europe/London",
  "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Australia/Sydney", "UTC",
];

export default function Settings() {
  const { profile, user, logout, timezone, refreshProfile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [form, setForm] = useState({ fullName: "", phone: "", timezone: "Asia/Kolkata" });
  const session = readSession();

  useEffect(() => {
    if (!profile) return;
    setForm({
      fullName: profile.fullName ?? "",
      phone: profile.phone ?? "",
      timezone: profile.timezone ?? "Asia/Kolkata",
    });
  }, [profile]);

  const save = async (e) => {
    e.preventDefault();
    if (form.fullName.trim().length < 2) {
      toast.error("A name needs at least two characters.");
      return;
    }
    setSaving(true);
    try {
      await extrasService.updateProfile({
        fullName: form.fullName.trim(),
        phone: form.phone.trim() || null,
        timezone: form.timezone,
      });
      await refreshProfile();
      toast.success("Profile saved. New doses will be scheduled in " + form.timezone + ".");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const onExport = async () => {
    setExporting(true);
    try {
      await extrasService.downloadExport();
      toast.success("Your data was downloaded as JSON.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const copyId = () => {
    navigator.clipboard?.writeText(profile?.id ?? "");
    setCopied(true);
    toast.success("Profile id copied — share it with the patient who is adding you.");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Settings</h2>
        <p className="mt-1 text-sm text-navy-500">Your profile, timezone and session.</p>
      </div>

      <section className="card p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-cyanbrand-400 font-display text-xl font-bold text-white">
            {profile?.fullName?.slice(0, 1)?.toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-[17px] font-bold text-navy-950">{profile?.fullName}</p>
            <p className="truncate text-[12.5px] text-navy-500">{user?.email}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <Badge tone="brand">{profile?.role}</Badge>
              <Badge tone="info">{timezone}</Badge>
            </div>
          </div>
        </div>

        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="label">Profile id</dt>
            <dd className="flex items-center gap-2">
              <code className="truncate rounded-lg bg-[#f6f8fc] px-2.5 py-1.5 font-mono text-[11.5px] text-navy-700">{profile?.id}</code>
              <button onClick={copyId} className="rounded-lg p-1.5 text-navy-400 hover:bg-navy-50 hover:text-navy-700" aria-label="Copy profile id">
                {copied ? <Check size={14} className="text-mint-600" /> : <Copy size={14} />}
              </button>
            </dd>
          </div>
          <div>
            <dt className="label">Phone</dt>
            <dd className="text-[13px] text-navy-700">{profile?.phone || <span className="text-navy-300">Not set</span>}</dd>
          </div>
          <div>
            <dt className="label">Timezone</dt>
            <dd className="flex items-center gap-1.5 text-[13px] text-navy-700"><Globe2 size={13} className="text-navy-400" /> {timezone}</dd>
          </div>
          <div>
            <dt className="label">Member since</dt>
            <dd className="text-[13px] text-navy-700">{profile?.createdAt ? formatDateTime(profile.createdAt, timezone) : "—"}</dd>
          </div>
        </dl>

        <form onSubmit={save} className="mt-5 grid gap-4 border-t border-navy-900/[0.06] pt-5 sm:grid-cols-2">
          <Field label="Full name" htmlFor="fullName" required>
            <Input id="fullName" value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} />
          </Field>
          <Field label="Phone" htmlFor="phone" hint="Optional. Not used for messages yet.">
            <Input id="phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="+91 ..." />
          </Field>
          <Field label="Timezone" htmlFor="timezone" className="sm:col-span-2"
            hint="Dose times are scheduled in this zone. Changing it re-schedules future doses, not recorded ones.">
            <Select id="timezone" value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}>
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </Select>
          </Field>
          <div className="flex items-center justify-between gap-2 sm:col-span-2">
            <button type="button" onClick={onExport} disabled={exporting} className="btn-secondary btn-sm">
              {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Download my data
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save changes
            </button>
          </div>
        </form>
      </section>

      <section className="card p-5">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950">
          <ShieldCheck size={15} className="text-navy-300" /> Session
        </h3>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 text-[12.5px]">
          <div>
            <dt className="text-navy-400">Stored in</dt>
            <dd className="font-medium text-navy-800">sessionStorage (this tab only)</dd>
          </div>
          <div>
            <dt className="text-navy-400">Access token expires</dt>
            <dd className="font-medium text-navy-800">
              {session?.expiresAt ? formatDateTime(new Date(session.expiresAt * 1000).toISOString(), timezone) : "—"}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-[11.5px] leading-relaxed text-navy-500">
          Tokens are refreshed automatically on a 401 and the request is retried once. If the refresh fails, you are
          signed out instead of being left in a half-broken state. Passwords are never stored in this app.
        </p>

        <button
          onClick={async () => { await logout(); toast.success("Signed out."); navigate("/login", { replace: true }); }}
          className="btn-secondary mt-4 text-red-600 ring-red-200 hover:bg-red-50"
        >
          <LogOut size={14} /> Sign out of this device
        </button>
      </section>

      <section className="card p-5">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-navy-950">
          <KeyRound size={15} className="text-navy-300" /> Security notes
        </h3>
        <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-navy-600">
          <li>· The browser never holds a Supabase key, service-role key or database password.</li>
          <li>· Every request is authorised again by the API — hiding a button is never the security control.</li>
          <li>· A caregiver sees a patient only while an active assignment exists.</li>
          <li>· Dose corrections are append-only: the previous record is kept, with the reason.</li>
        </ul>
      </section>
    </div>
  );
}
