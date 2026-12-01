import { Link } from "react-router-dom";
import {
  ArrowRight, BellRing, CalendarClock, CheckCircle2, ChevronRight, ClipboardList, HeartPulse,
  Lock, PillIcon, ShieldCheck, Sparkles, TrendingUp, Users,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Logo } from "../components/ui/Logo.jsx";
import { ProgressRing } from "../components/ui/ProgressRing.jsx";

const PREVIEW_SERIES = [
  { d: "Mon", v: 92 }, { d: "Tue", v: 100 }, { d: "Wed", v: 78 },
  { d: "Thu", v: 96 }, { d: "Fri", v: 100 }, { d: "Sat", v: 88 }, { d: "Sun", v: 100 },
];

const FEATURES = [
  {
    icon: CalendarClock,
    title: "Timezone-aware schedules",
    body: "Timings are stored as local wall-clock times in the patient's zone and converted to exact instants, so a dose is never an hour off — including across daylight-saving changes.",
  },
  {
    icon: PillIcon,
    title: "Medicines that version, not vanish",
    body: "Editing a medicine closes the current schedule version and opens a new one. Recorded doses keep pointing at the version that produced them.",
  },
  {
    icon: BellRing,
    title: "Overdue detection you can trust",
    body: "A grace period marks unconfirmed doses as missed; escalations are recorded for the family. In-app reminders surface the next dose that needs attention.",
  },
  {
    icon: Users,
    title: "Caregivers with real boundaries",
    body: "A family member sees a patient only through an active assignment. Revoke it and access stops on the next request — enforced server-side, not hidden in the UI.",
  },
  {
    icon: ClipboardList,
    title: "Append-only dose history",
    body: "Correcting a dose never overwrites the old row: it supersedes it, with the reason recorded. The history of what really happened stays intact.",
  },
  {
    icon: HeartPulse,
    title: "Health records, not diagnoses",
    body: "Blood pressure, glucose, heart rate, temperature, weight and symptoms are recorded and charted plainly. The platform reports numbers; it never pretends to diagnose.",
  },
];

const STEPS = [
  { n: "01", title: "Create the patient profile", body: "Sign up with your timezone — that one choice drives every reminder you will ever receive." },
  { n: "02", title: "Add a medicine and its timings", body: "Name, strength, stock and up to several daily slots with the days of the week that apply." },
  { n: "03", title: "Confirm doses in one tap", body: "Taken or skipped, from the dashboard or from a family member's phone. Stock follows automatically." },
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-white">
      {/* ---------------------------------------------------------------- nav */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-navy-950/80 backdrop-blur-lg">
        <div className="mx-auto flex h-[68px] max-w-[1180px] items-center gap-6 px-5">
          <Link to="/" aria-label="MEDTRACK home"><Logo tone="light" /></Link>
          <nav className="ml-4 hidden items-center gap-7 text-sm font-medium text-white/60 md:flex">
            <a href="#features" className="transition-colors hover:text-white">Features</a>
            <a href="#how" className="transition-colors hover:text-white">How it works</a>
            <a href="#family" className="transition-colors hover:text-white">For families</a>
            <a href="#trust" className="transition-colors hover:text-white">Security</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login" className="rounded-xl px-3.5 py-2 text-sm font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white">
              Sign in
            </Link>
            <Link to="/register" className="btn-primary btn-sm sm:px-4 sm:py-2.5 sm:text-sm">
              Get started <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      {/* --------------------------------------------------------------- hero */}
      <section className="relative overflow-hidden bg-navy-950 pb-24 pt-16 text-white sm:pt-20">
        <div className="pointer-events-none absolute inset-0 grid-lines opacity-[0.55]" />
        <div className="pointer-events-none absolute -left-40 top-10 h-[420px] w-[420px] rounded-full bg-brand-600/25 blur-[130px]" />
        <div className="pointer-events-none absolute -right-24 top-0 h-[380px] w-[380px] rounded-full bg-cyanbrand-500/20 blur-[120px]" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#f6f8fc] to-transparent" />

        <div className="relative mx-auto grid max-w-[1180px] items-center gap-14 px-5 lg:grid-cols-[1.02fr_1fr]">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyanbrand-300">
              <Sparkles size={12} /> Smart medication management
            </span>

            <h1 className="mt-6 font-display text-[2.6rem] font-extrabold leading-[1.06] tracking-tight sm:text-[3.4rem]">
              Never Miss a Dose.
              <span className="mt-1 block bg-gradient-to-r from-cyanbrand-300 via-brand-300 to-white bg-clip-text text-transparent">
                Never Lose Your Health Records.
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-white/65 sm:text-base">
              MEDTRACK keeps a household's medicines, timings and health readings in one calm place — and
              lets the people who care for them stay informed, with access that is granted deliberately and
              revoked instantly.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/register" className="btn-primary px-5 py-3 text-[15px]">
                Create your account <ArrowRight size={16} />
              </Link>
              <Link to="/login" className="btn px-5 py-3 text-[15px] font-semibold text-white ring-1 ring-white/20 transition-colors hover:bg-white/10">
                I already have one
              </Link>
            </div>

            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/55">
              {["No card required", "Timezone-aware from day one", "Built on PostgreSQL + Supabase"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-mint-400" /> {t}
                </li>
              ))}
            </ul>
          </div>

          {/* product preview */}
          <div className="relative animate-fade-up [animation-delay:120ms]">
            <div className="absolute -inset-6 rounded-[2rem] bg-gradient-to-tr from-brand-500/20 via-transparent to-cyanbrand-400/20 blur-2xl" />
            <div className="relative rounded-[1.6rem] border border-white/12 bg-white/[0.045] p-2.5 shadow-[0_40px_80px_-40px_rgba(0,0,0,0.8)] backdrop-blur">
              <div className="rounded-[1.25rem] bg-white p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-navy-400">Today · 8 of 10 doses</p>
                    <p className="mt-0.5 font-display text-lg font-bold text-navy-950">Good morning, Asha</p>
                  </div>
                  <span className="chip bg-mint-500/12 text-mint-600 ring-mint-500/25">
                    <span className="h-1.5 w-1.5 rounded-full bg-current" /> 92% adherence
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-[auto,1fr] items-center gap-5">
                  <ProgressRing value={92} size={104} stroke={9} sublabel="Week" />
                  <div className="h-[104px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={PREVIEW_SERIES} margin={{ top: 6, right: 2, left: 2, bottom: 0 }}>
                        <defs>
                          <linearGradient id="lp" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#346ef7" stopOpacity={0.28} />
                            <stop offset="100%" stopColor="#346ef7" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="d" tick={{ fontSize: 10, fill: "#94b3e0" }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #e2eaf7", fontSize: 12 }} />
                        <Area type="monotone" dataKey="v" stroke="#346ef7" strokeWidth={2.5} fill="url(#lp)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-navy-900/[0.06] bg-white px-3 py-2.5">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-mint-500/12 text-mint-600"><TrendingUp size={14} /></span>
                  <p className="text-[11px] font-semibold text-navy-800">Stock tracked automatically</p>
                  <p className="ml-auto text-[10.5px] text-navy-400">23 days left</p>
                </div>

                <div className="mt-4 space-y-2">
                  {[
                    { name: "Metformin", dose: "500 mg · Morning", time: "8:00 AM", state: "Taken", tone: "mint" },
                    { name: "Amlodipine", dose: "5 mg · Morning", time: "8:00 AM", state: "Taken", tone: "mint" },
                    { name: "Atorvastatin", dose: "20 mg · Night", time: "9:30 PM", state: "Due soon", tone: "brand" },
                  ].map((row) => (
                    <div key={row.name} className="flex items-center gap-3 rounded-xl bg-[#f6f8fc] px-3 py-2.5">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-brand-600 ring-1 ring-navy-900/[0.06]">
                        <PillIcon size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-navy-900">{row.name}</p>
                        <p className="truncate text-[11px] text-navy-400">{row.dose} · {row.time}</p>
                      </div>
                      <span className={`chip ${row.tone === "mint" ? "bg-mint-500/12 text-mint-600 ring-mint-500/25" : "bg-brand-500/10 text-brand-600 ring-brand-500/20"}`}>
                        {row.state}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="mt-7 text-center text-[10px] uppercase tracking-[0.16em] text-white/30">Product preview · sample data</p>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ features */}
      <section id="features" className="mx-auto max-w-[1180px] px-5 py-20 sm:py-24">
        <div className="max-w-2xl">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">The platform</span>
          <h2 className="mt-3 font-display text-[1.9rem] font-extrabold leading-tight text-navy-950 sm:text-[2.35rem]">
            Everything a household needs to keep medication on track
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-navy-500">
            Not a reminder app with a database behind it — a scheduling engine where stock, adherence and
            family access all follow from the same source of truth.
          </p>
        </div>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="card card-hover group p-6">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-cyanbrand-500/10 text-brand-600 ring-1 ring-brand-500/10">
                <Icon size={20} strokeWidth={1.9} />
              </span>
              <h3 className="mt-4 text-[15px] font-semibold text-navy-950">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-navy-500">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* --------------------------------------------------------- how it works */}
      <section id="how" className="border-y border-navy-900/[0.07] bg-[#f6f8fc] py-20 sm:py-24">
        <div className="mx-auto max-w-[1180px] px-5">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-xl">
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">How it works</span>
              <h2 className="mt-3 font-display text-[1.9rem] font-extrabold leading-tight text-navy-950 sm:text-[2.35rem]">
                Three steps, then it runs quietly
              </h2>
            </div>
            <Link to="/register" className="link inline-flex items-center gap-1 text-sm">
              Start now <ChevronRight size={15} />
            </Link>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <div key={s.n} className="relative card p-7">
                <span className="font-display text-3xl font-extrabold text-navy-100">{s.n}</span>
                <h3 className="mt-3 text-[15px] font-semibold text-navy-950">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-navy-500">{s.body}</p>
                {i < STEPS.length - 1 && (
                  <ArrowRight className="absolute -right-3.5 top-1/2 hidden -translate-y-1/2 text-navy-200 md:block" size={20} />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- family */}
      <section id="family" className="mx-auto max-w-[1180px] px-5 py-20 sm:py-24">
        <div className="grid items-center gap-14 lg:grid-cols-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">For families</span>
            <h2 className="mt-3 font-display text-[1.9rem] font-extrabold leading-tight text-navy-950 sm:text-[2.35rem]">
              Care that includes the people doing the caring
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-navy-500">
              A daughter checking whether her father took his evening tablet should not need his password.
              Caregiver access is a deliberate assignment — active, scoped, and revocable in one click.
            </p>
            <ul className="mt-7 space-y-3.5">
              {[
                { t: "Assigned patients only", d: "No assignment, no access — not even with the right patient id." },
                { t: "Actions attributed", d: "Every confirmation records who did it: the patient, or the family member." },
                { t: "Instant revocation", d: "Revoking an assignment cuts access on the very next request." },
              ].map((r) => (
                <li key={r.t} className="flex gap-3">
                  <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-mint-500" />
                  <div>
                    <p className="text-sm font-semibold text-navy-900">{r.t}</p>
                    <p className="text-sm text-navy-500">{r.d}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-brand-100/60 via-transparent to-cyanbrand-500/10 blur-xl" />
            <div className="relative card overflow-hidden p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-cyanbrand-400 text-sm font-bold text-white">RR</span>
                  <div>
                    <p className="text-sm font-semibold text-navy-950">Rao family</p>
                    <p className="text-[11px] text-navy-400">2 caregiver assignments · Asia/Kolkata</p>
                  </div>
                </div>
                <span className="chip bg-mint-500/12 text-mint-600 ring-mint-500/25">Active</span>
              </div>

              <div className="mt-5 space-y-2.5">
                {[
                  { name: "Evening dose · Metformin", who: "Confirmed by Priya", at: "8:06 PM", ok: true },
                  { name: "Night dose · Atorvastatin", who: "Due in 2 hours", at: "9:30 PM", ok: false },
                  { name: "Morning BP reading", who: "128/82 mmHg", at: "7:40 AM", ok: true },
                ].map((r) => (
                  <div key={r.name} className="flex items-center gap-3 rounded-xl bg-[#f6f8fc] px-3.5 py-3">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${r.ok ? "bg-mint-500" : "bg-brand-500"}`} />
                    <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-navy-800">{r.name}</p>
                    <p className="shrink-0 text-[11px] text-navy-400">{r.who}</p>
                    <p className="shrink-0 text-[11px] font-semibold text-navy-600">{r.at}</p>
                  </div>
                ))}
              </div>

              <div className="mt-5 rounded-xl border border-dashed border-navy-200 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">Escalation</p>
                <p className="mt-1 text-[13px] text-navy-600">
                  If a dose is still unconfirmed 90 minutes after it was due, the family is alerted in-app.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- trust */}
      <section id="trust" className="border-t border-navy-900/[0.07] bg-navy-950 py-20 text-white sm:py-24">
        <div className="mx-auto max-w-[1180px] px-5">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyanbrand-300">Security</span>
              <h2 className="mt-3 font-display text-[1.9rem] font-extrabold leading-tight sm:text-[2.35rem]">
                Access is decided on the server, every time
              </h2>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-white/60">
                The browser holds a short-lived access token and nothing else. Every read and write is
                authorised again by the API against who you are — not against what the page happened to
                display.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: Lock, t: "Tokens, not secrets", d: "The frontend never holds a database key, service-role key or sweep token." },
                { icon: ShieldCheck, t: "Server-side authorisation", d: "Role and assignment checks run on every request; 403 is rendered as “no access”, not as a bug." },
                { icon: ClipboardList, t: "Auditable history", d: "Dose corrections supersede rather than overwrite, with the reason kept." },
                { icon: Users, t: "Least privilege", d: "Caregivers confirm doses. They cannot edit a patient's medicines." },
              ].map(({ icon: Icon, t, d }) => (
                <div key={t} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <Icon size={18} className="text-cyanbrand-300" />
                  <p className="mt-3 text-sm font-semibold text-white">{t}</p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-white/50">{d}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------------- cta */}
      <section className="relative overflow-hidden bg-white py-20">
        <div className="mx-auto max-w-[1180px] px-5">
          <div className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-brand-600 via-brand-500 to-cyanbrand-500 px-8 py-14 text-center shadow-lift sm:px-14">
            <div className="pointer-events-none absolute inset-0 grid-lines opacity-20" />
            <div className="relative">
              <h2 className="mx-auto max-w-2xl font-display text-[1.9rem] font-extrabold leading-tight text-white sm:text-[2.5rem]">
                Start with one medicine. Add the rest as you go.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-[15px] text-white/80">
                A patient account, a first medicine and its timings — two minutes, and the schedule is live.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link to="/register" className="btn bg-white px-6 py-3 text-[15px] text-brand-700 shadow-lg hover:bg-white/90">
                  Create your account <ArrowRight size={16} />
                </Link>
                <Link to="/login" className="btn px-6 py-3 text-[15px] font-semibold text-white ring-1 ring-white/40 hover:bg-white/10">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------- footer */}
      <footer className="border-t border-navy-900/[0.07] bg-white py-12">
        <div className="mx-auto max-w-[1180px] px-5">
          <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-sm">
              <Logo />
              <p className="mt-3 text-sm leading-relaxed text-navy-500">
                Smart medication scheduling and family healthcare management, built for the people who
                actually keep the household's health on track.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-10 text-sm sm:gap-16">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-navy-400">Product</p>
                <ul className="mt-3 space-y-2 text-navy-600">
                  <li><a href="#features" className="hover:text-navy-950">Features</a></li>
                  <li><a href="#how" className="hover:text-navy-950">How it works</a></li>
                  <li><a href="#family" className="hover:text-navy-950">For families</a></li>
                </ul>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-navy-400">Account</p>
                <ul className="mt-3 space-y-2 text-navy-600">
                  <li><Link to="/register" className="hover:text-navy-950">Create account</Link></li>
                  <li><Link to="/login" className="hover:text-navy-950">Sign in</Link></li>
                  <li><Link to="/forgot-password" className="hover:text-navy-950">Forgot password</Link></li>
                </ul>
              </div>
            </div>
          </div>
          <div className="mt-10 flex flex-col gap-2 border-t border-navy-900/[0.07] pt-6 text-xs text-navy-400 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} MEDTRACK. A buildathon project — not a medical device.</p>
            <p>Records and reminders only. It does not diagnose or replace medical advice.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
