import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import { Logo } from "../ui/Logo.jsx";

export default function AuthLayout({ children, title, subtitle, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* brand panel */}
      <aside className="relative hidden overflow-hidden bg-navy-950 p-10 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 grid-lines opacity-50" />
        <div className="pointer-events-none absolute -left-24 bottom-0 h-[420px] w-[420px] rounded-full bg-brand-600/25 blur-[130px]" />
        <div className="pointer-events-none absolute -right-20 top-10 h-[320px] w-[320px] rounded-full bg-cyanbrand-500/20 blur-[110px]" />

        <div className="relative">
          <Link to="/"><Logo tone="light" subtitle="Healthcare OS" /></Link>
        </div>

        <div className="relative mt-auto max-w-md">
          <h2 className="font-display text-[2.1rem] font-extrabold leading-tight">
            The calmest way to keep a family's medication on track.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-white/60">
            Timings in your own timezone, stock that follows every dose, and family access you can grant or
            withdraw in a click.
          </p>

          <ul className="mt-8 space-y-3">
            {[
              "Doses generated from versioned schedules",
              "Stock derived from a ledger — never double-counted",
              "Caregivers see only assigned patients",
            ].map((t) => (
              <li key={t} className="flex items-center gap-2.5 text-sm text-white/70">
                <CheckCircle2 size={16} className="text-mint-400" /> {t}
              </li>
            ))}
          </ul>

          <div className="mt-10 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[12px] text-white/50">
            <ShieldCheck size={15} className="text-cyanbrand-300" />
            Your browser holds a short-lived access token only — never a database key.
          </div>
        </div>

        <p className="relative mt-10 text-[11px] text-white/25">
          © {new Date().getFullYear()} MEDTRACK · Built for the buildathon
        </p>
      </aside>

      {/* form panel */}
      <main className="flex flex-col justify-center bg-white px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[400px] animate-fade-up">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link to="/"><Logo /></Link>
          </div>

          <Link to="/" className="mb-6 inline-flex items-center gap-1.5 text-xs font-semibold text-navy-400 hover:text-navy-700">
            <ArrowLeft size={13} /> Back to home
          </Link>

          <h1 className="font-display text-[1.7rem] font-extrabold tracking-tight text-navy-950">{title}</h1>
          {subtitle && <p className="mt-2 text-sm leading-relaxed text-navy-500">{subtitle}</p>}

          <div className="mt-8">{children}</div>

          {footer && <div className="mt-7 text-center text-sm text-navy-500">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
