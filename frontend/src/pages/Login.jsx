import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2, Sparkles } from "lucide-react";
import AuthLayout from "../components/layout/AuthLayout.jsx";
import { Field, Input } from "../components/ui/Field.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";

// Optional showcase account. Only appears when VITE_DEMO_EMAIL / VITE_DEMO_PASSWORD
// are set in the environment; it calls the same /api/auth/login endpoint as the form
// (no bypass, no stored credential, no fake session).
const DEMO = {
  email: import.meta.env.VITE_DEMO_EMAIL || "",
  password: import.meta.env.VITE_DEMO_PASSWORD || "",
  label: import.meta.env.VITE_DEMO_LABEL || "Demo account",
};

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [form, setForm] = useState({ email: location.state?.email ?? "", password: "" });
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(location.state?.notice ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const validate = () => {
    const next = {};
    if (!form.email.trim()) next.email = "Enter the email you signed up with.";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) next.email = "That does not look like an email address.";
    if (!form.password) next.password = "Enter your password.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setBanner("");
    if (!validate()) return;
    setBusy(true);
    try {
      await login({ email: form.email.trim(), password: form.password });
      toast.success("Signed in.");
      navigate(location.state?.from ?? "/app", { replace: true });
    } catch (err) {
      const fieldErrors = err.fieldErrors ?? {};
      setErrors(fieldErrors);
      setBanner(
        err.code === "UNAUTHENTICATED"
          ? "That email and password combination did not work. Please check both and try again."
          : err.message
      );
    } finally {
      setBusy(false);
    }
  };

  const onDemo = async () => {
    setBanner("");
    setDemoBusy(true);
    try {
      await login({ email: DEMO.email, password: DEMO.password });
      toast.success("Signed in to the demo account.");
      navigate("/app", { replace: true });
    } catch (err) {
      setBanner(err.message);
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to see today's schedule and your family's health records."
      footer={
        <>
          New to MEDTRACK? <Link to="/register" className="link">Create an account</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {banner && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-red-100">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{banner}</span>
          </div>
        )}

        <Field label="Email address" htmlFor="email" error={errors.email} required>
          <Input
            id="email" type="email" autoComplete=" email" placeholder="you@example.com"
            value={form.email} onChange={set("email")} error={errors.email} autoFocus
          />
        </Field>

        <Field label="Password" htmlFor="password" error={errors.password} required>
          <div className="relative">
            <Input
              id="password" type={showPassword ? "text" : "password"} autoComplete="current-password"
              placeholder="Your password" value={form.password} onChange={set("password")}
              error={errors.password} className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-navy-400 hover:bg-navy-50 hover:text-navy-700"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </Field>

        <div className="flex items-center justify-end">
          <Link to="/forgot-password" className="text-xs font-semibold text-brand-600 hover:underline">Forgot your password?</Link>
        </div>

        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>
          {busy ? <><Loader2 size={16} className="animate-spin" /> Signing in…</> : "Sign in"}
        </button>

        {DEMO.email && DEMO.password && (
          <>
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-navy-100" />
              <span className="text-[10px] font-semibold uppercase tracking-widest text-navy-300">or</span>
              <span className="h-px flex-1 bg-navy-100" />
            </div>
            <button type="button" onClick={onDemo} disabled={demoBusy || busy} className="btn-secondary w-full py-3">
              {demoBusy ? <><Loader2 size={15} className="animate-spin" /> Opening demo…</> : <><Sparkles size={15} className="text-brand-600" /> Sign in to the demo account</>}
            </button>
            <p className="text-center text-[11px] text-navy-400">
              {DEMO.label} · a seeded, fictional account for reviewers
            </p>
          </>
        )}

        <p className="text-center text-[11px] leading-relaxed text-navy-400">
          Your session is kept for this browser tab only and is cleared when you close it.
        </p>
      </form>
    </AuthLayout>
  );
}
