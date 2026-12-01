import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, BarChart3, Bell, Boxes, CalendarClock, ChevronDown, HeartPulse, LayoutDashboard,
  LogOut, Menu, PillIcon, Settings, Sparkles, UserRound, Users, X,
} from "lucide-react";
import { Logo } from "../ui/Logo.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { scheduleService } from "../../services/scheduleService.js";
import { useToast } from "../../context/ToastContext.jsx";
import { formatTime, relativeMinutes } from "../../utils/datetime.js";

const PATIENT_NAV = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/app/medicines", label: "Medicines", icon: PillIcon },
  { to: "/app/schedule", label: "Schedule", icon: CalendarClock },
  { to: "/app/stock", label: "Stock", icon: Boxes },
  { to: "/app/health", label: "Health records", icon: HeartPulse },
  { to: "/app/reports", label: "Reports", icon: BarChart3 },
  { to: "/app/family", label: "Family access", icon: Users },
];

const CAREGIVER_NAV = [
  { to: "/app", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/app/care", label: "My patients", icon: Users },
  { to: "/app/health", label: "Health records", icon: HeartPulse },
  { to: "/app/reports", label: "Reports", icon: BarChart3 },
];

const SECONDARY_NAV = [
  { to: "/app/roadmap", label: "Coming next", icon: Sparkles },
  { to: "/app/settings", label: "Settings", icon: Settings },
];

const TITLES = {
  "/app": "Dashboard",
  "/app/medicines": "Medicines",
  "/app/schedule": "Schedule",
  "/app/stock": "Stock",
  "/app/health": "Health records",
  "/app/reports": "Reports",
  "/app/family": "Family access",
  "/app/care": "My patients",
  "/app/roadmap": "Coming next",
  "/app/settings": "Settings",
};

export default function AppShell() {
  const { profile, role, logout, timezone } = useAuth();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const nav = role === "caregiver" ? CAREGIVER_NAV : PATIENT_NAV;

  // In-app reminder: the only reliable notification path today (no push service
  // is wired yet — see the roadmap page). Polled, not promised.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const doses = await scheduleService.upcoming({ withinMinutes: 240 });
        if (!alive) return;
        setAlerts(doses.filter((d) => d.status === "pending"));
      } catch { /* the banner is not worth an error state */ }
    };
    load();
    const t = setInterval(load, 5 * 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => { setOpen(false); setMenuOpen(false); }, [location.pathname]);

  const overdue = useMemo(() => alerts.filter((a) => a.isOverdue), [alerts]);
  const title = (() => {
    if (TITLES[location.pathname]) return TITLES[location.pathname];
    const p = location.pathname;
    if (p === "/app/medicines/new") return "Add medicine";
    if (/^\/app\/medicines\/[^/]+\/edit$/.test(p)) return "Edit medicine";
    if (/^\/app\/medicines\/[^/]+$/.test(p)) return "Medicine";
    return "MEDTRACK";
  })();

  const onLogout = async () => {
    await logout();
    toast.success("Signed out securely.");
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#f6f8fc]">
      {/* ---------- sidebar ---------- */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[264px] transform border-r border-navy-900/[0.07] bg-navy-950 transition-transform duration-200 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Logo tone="light" subtitle="Healthcare OS" />
          <button className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <nav className="mt-3 flex h-[calc(100vh-4rem)] flex-col overflow-y-auto px-3 pb-6">
          <p className="px-3 pb-2 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">Workspace</p>
          <ul className="space-y-1">
            {nav.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive ? "bg-white/[0.10] text-white" : "text-white/60 hover:bg-white/[0.06] hover:text-white"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon size={17} strokeWidth={2} className={isActive ? "text-cyanbrand-400" : "text-white/45 group-hover:text-white/80"} />
                      {label}
                      {to === "/app" && overdue.length > 0 && (
                        <span className="ml-auto rounded-full bg-red-500/90 px-1.5 py-0.5 text-[10px] font-bold text-white">{overdue.length}</span>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>

          <p className="px-3 pb-2 pt-6 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">Account</p>
          <ul className="space-y-1">
            {SECONDARY_NAV.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  className={({ isActive }) =>
                    `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive ? "bg-white/[0.10] text-white" : "text-white/60 hover:bg-white/[0.06] hover:text-white"
                    }`
                  }
                >
                  <Icon size={17} strokeWidth={2} className="text-white/45 group-hover:text-white/80" />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="mt-auto rounded-xl bg-white/[0.05] p-3 ring-1 ring-white/10">
            <p className="text-[11px] font-semibold text-white/80">Demo environment</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">
              Backend runs in memory mode until Supabase is configured. Data resets on restart.
            </p>
          </div>
        </nav>
      </aside>

      {open && <div className="fixed inset-0 z-30 bg-navy-950/40 lg:hidden" onClick={() => setOpen(false)} />}

      {/* ---------- main ---------- */}
      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-20 border-b border-navy-900/[0.07] bg-white/85 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <button className="rounded-lg p-2 text-navy-500 hover:bg-navy-50 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu size={19} />
            </button>

            <div className="min-w-0">
              <h1 className="truncate font-display text-[15px] font-semibold text-navy-950">{title}</h1>
              <p className="truncate text-[11px] text-navy-400">
                {profile?.fullName} · {profile?.role} · {timezone}
              </p>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                className="relative rounded-xl p-2.5 text-navy-500 hover:bg-navy-50"
                onClick={() => navigate("/app/schedule")}
                aria-label={`${overdue.length} doses need attention`}
                title={overdue.length ? `${overdue.length} dose(s) overdue` : "No overdue doses"}
              >
                <Bell size={18} />
                {overdue.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" />
                )}
              </button>

              <div className="relative">
                <button
                  onClick={() => setMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-xl py-1.5 pl-1.5 pr-2 hover:bg-navy-50"
                >
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-cyanbrand-400 text-xs font-bold text-white">
                    {profile?.fullName?.slice(0, 1)?.toUpperCase() ?? "M"}
                  </span>
                  <ChevronDown size={14} className="text-navy-400" />
                </button>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                    <div className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl bg-white p-1.5 shadow-lift ring-1 ring-navy-900/10">
                      <div className="px-3 py-2">
                        <p className="truncate text-sm font-semibold text-navy-950">{profile?.fullName}</p>
                        <p className="truncate text-xs text-navy-400">{profile?.id}</p>
                      </div>
                      <NavLink to="/app/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-navy-700 hover:bg-navy-50">
                        <UserRound size={15} /> Profile &amp; timezone
                      </NavLink>
                      <button onClick={onLogout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50">
                        <LogOut size={15} /> Sign out
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {overdue.length > 0 && (
            <div className="flex items-center gap-2 border-t border-amber-200/60 bg-amber-50 px-4 py-2 text-xs text-amber-800 sm:px-6">
              <Activity size={13} />
              <span className="font-semibold">{overdue.length} dose{overdue.length > 1 ? "s" : ""} overdue.</span>
              <span className="hidden sm:inline">
                Next: {overdue[0].medicineName} ({relativeMinutes(overdue[0].scheduledFor).label} ago at {formatTime(overdue[0].scheduledFor, timezone)}).
              </span>
              <NavLink to="/app/schedule" className="ml-auto shrink-0 font-semibold underline underline-offset-2">Review</NavLink>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
