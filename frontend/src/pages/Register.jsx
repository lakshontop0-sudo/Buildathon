import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MailCheck, UserRound, Users } from "lucide-react";
import AuthLayout from "../components/layout/AuthLayout.jsx";
import { Field, Input, Select } from "../components/ui/Field.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

const TIMEZONES = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Europe/London",
  "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles",
  "Australia/Sydney", "UTC",
];

const ROLES = [
  { value: "patient", label: "Patient", icon: UserRound, blurb: "I manage my own medicines and records." },
  { value: "caregiver", label: "Caregiver", icon: Users, blurb: "I look after someone else's medication." },
];

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [form, setForm] = useState({
    fullName: "", email: "", password: "", role: "patient", timezone: "Asia/Kolkata",
  });
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const strength = (() => {
    const p = form.password;
    let s = 0;
    if (p.length >= 8) s++;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
    if (/\d/.test(p)) s++;
    if (/[^A-Za-z0-9]/.test(p)) s++;
    return s;
  })();

  const validate = () => {
    const next = {};
    if (!form.fullName.trim()) next.fullName = "Tell us what to call you.";
    else if (form.fullName.trim().length < 2) next.fullName = "That is a little short for a name.";
    if (!form.email.trim()) next.email = "An email address is needed to sign in.";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) next.email = "That does not look like an email address.";
    if (!form.password) next.password = "Choose a password.";
    else if (form.password.length < 8) next.password = "Use at least 8 characters — the server requires it.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setBanner("");
    if (!validate()) return;
    setBusy(true);
    try {
      const data = await register({
        email: form.email.trim(),
        password: form.password,
        fullName: form.fullName.trim(),
        role: form.role,
        timezone: form.timezone,
      });

      if (data.emailConfirmationRequired) {
        setConfirmation(form.email.trim());
        return;
      }
      toast.success("Account created. Welcome to MEDTRACK.");
      if (form.role === "patient") navigate("/app/medicines/new?welcome=1", { replace: true });
      else navigate("/app", { replace: true });
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      setBanner(
        err.status === 409 || /already|exists/i.test(err.message)
          ? "An account with this email already exists. Try signing in instead."
          : err.message
      );
    } finally {
      setBusy(false);
    }
  };

  if (confirmation) {
    return (
      <AuthLayout title="Confirm your email" subtitle={`We created your account for ${confirmation}.`}>
        <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-5 text-center">
          <MailCheck size={30} className="mx-auto text-brand-600" />
          <p className="mt-3 text-sm leading-relaxed text-navy-700">
            This Supabase project has <strong>email confirmation switched on</strong>, so no session was
            issued yet. Open the confirmation link in your inbox, then sign in.
          </p>
        </div>
        <Link to="/login" state={{ email: confirmation, notice: "Confirm your email, then sign in below." }} className="btn-primary mt-6 w-full py-3">
          Go to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Two minutes to a live schedule. You can add medicines straight after."
      footer={<>Already have an account? <Link to="/login" className="link">Sign in</Link></>}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {banner && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-red-100">
            <AlertCircle size={16} className="mt-0.5 shrink-0" /><span>{banner}</span>
          </div>
        )}

        <Field label="Full name" htmlFor="fullName" error={errors.fullName} required>
          <Input id="fullName" value={form.fullName} onChange={set("fullName")} placeholder="Asha Rao" error={errors.fullName} autoFocus />
        </Field>

        <Field label="Email address" htmlFor="email" error={errors.email} required>
          <Input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@example.com" error={errors.email} />
        </Field>

        <Field label="Password" htmlFor="password" error={errors.password} required hint="At least 8 characters. The server enforces this too.">
          <div className="relative">
            <Input
              id="password" type={showPassword ? "text" : "password"} autoComplete="new-password"
              value={form.password} onChange={set("password")} placeholder="Choose a password"
              error={errors.password} className="pr-11"
            />
            <button
              type="button" onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-navy-400 hover:bg-navy-50 hover:text-navy-700"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {form.password && (
            <div className="mt-2 flex gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className={`h-1 flex-1 rounded-full ${strength >= i ? (strength >= 3 ? "bg-mint-500" : "bg-amber-400") : "bg-navy-100"}`} />
              ))}
            </div>
          )}
        </Field>

        <Field label="I am a" required>
          <div className="grid grid-cols-2 gap-2.5">
            {ROLES.map(({ value, label, icon: Icon, blurb }) => (
              <button
                key={value}
                type="button"
                onClick={() => setForm((f) => ({ ...f, role: value }))}
                className={`rounded-xl border p-3 text-left transition-all ${
                  form.role === value
                    ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500"
                    : "border-navy-200 hover:border-navy-300 hover:bg-navy-50/50"
                }`}
              >
                <Icon size={16} className={form.role === value ? "text-brand-600" : "text-navy-400"} />
                <span className="mt-2 block text-sm font-semibold text-navy-900">{label}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-navy-500">{blurb}</span>
              </button>
            ))}
          </div>
          {form.role === "caregiver" && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] text-navy-500">
              <CheckCircle2 size={12} className="mt-0.5 shrink-0 text-mint-500" />
              A patient must assign you before you can see anything — a caregiver account starts empty by design.
            </p>
          )}
        </Field>

        <Field label="Timezone" htmlFor="timezone" hint="Dose times are scheduled in this zone. It is what keeps 8:00 AM actually 8:00 AM.">
          <Select id="timezone" value={form.timezone} onChange={set("timezone")}>
            {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
          </Select>
        </Field>

        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>
          {busy ? <><Loader2 size={16} className="animate-spin" /> Creating account…</> : "Create account"}
        </button>

        <p className="text-center text-[11px] leading-relaxed text-navy-400">
          By continuing you agree that MEDTRACK records information you enter and is not a medical device.
        </p>
      </form>
    </AuthLayout>
  );
}
