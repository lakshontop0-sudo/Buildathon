import { useState } from "react";
import { Check, Copy, Globe2, Info, KeyRound, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { useNavigate } from "react-router-dom";
import { Badge } from "../components/ui/Bits.jsx";
import { readSession } from "../services/api.js";
import { formatDateTime } from "../utils/datetime.js";

export default function Settings() {
  const { profile, user, logout, timezone } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const session = readSession();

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

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-dashed border-navy-200 bg-[#fafcff] px-3.5 py-3">
          <Info size={14} className="mt-0.5 shrink-0 text-navy-400" />
          <p className="text-[11.5px] leading-relaxed text-navy-500">
            Profile editing is not wired: the API exposes <code className="font-mono">GET /api/auth/me</code> but no
            update route. Changing your name, phone or timezone today means changing it in the backend. This screen
            reports that rather than showing a form that cannot save.
          </p>
        </div>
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
