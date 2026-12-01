import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Bell, CalendarClock, CheckCheck, PackageX } from "lucide-react";
import { extrasService } from "../../services/extrasService.js";
import { relativeMinutes, formatTime } from "../../utils/datetime.js";
import { useAuth } from "../../context/AuthContext.jsx";

const ICONS = {
  overdue_dose: { icon: AlertTriangle, tone: "text-red-600 bg-red-50" },
  low_stock: { icon: PackageX, tone: "text-amber-600 bg-amber-50" },
  upcoming_dose: { icon: CalendarClock, tone: "text-brand-600 bg-brand-50" },
};

export default function NotificationsMenu() {
  const { timezone } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const box = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await extrasService.notifications();
      setItems(data.notifications ?? []);
      setUnread(data.unread ?? 0);
    } catch { /* the bell is not worth an error state */ } finally { setLoading(false); }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 120000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const markAll = async () => {
    const ids = items.filter((i) => !i.read).map((i) => i.id);
    if (!ids.length) return;
    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
    setUnread(0);
    try { await extrasService.markRead(ids); } catch { /* optimistic */ }
  };

  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-xl p-2.5 text-navy-500 hover:bg-navy-50"
        aria-label={unread ? `${unread} unread notifications` : "Notifications"}
        aria-expanded={open}
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[340px] overflow-hidden rounded-xl bg-white shadow-lift ring-1 ring-navy-900/10">
          <div className="flex items-center justify-between border-b border-navy-900/[0.06] px-3.5 py-2.5">
            <p className="text-[13px] font-semibold text-navy-950">Notifications</p>
            <button onClick={markAll} disabled={!unread} className="flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline disabled:text-navy-300 disabled:no-underline">
              <CheckCheck size={12} /> Mark all read
            </button>
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {loading && !items.length ? (
              <p className="px-3.5 py-6 text-center text-[12px] text-navy-400">Loading…</p>
            ) : items.length === 0 ? (
              <p className="px-3.5 py-8 text-center text-[12px] text-navy-400">
                Nothing needs your attention right now.
              </p>
            ) : (
              <ul className="divide-y divide-navy-900/[0.05]">
                {items.map((n) => {
                  const meta = ICONS[n.type] ?? ICONS.upcoming_dose;
                  const Icon = meta.icon;
                  return (
                    <li key={n.id} className={`flex gap-2.5 px-3.5 py-2.5 ${n.read ? "opacity-60" : ""}`}>
                      <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${meta.tone}`}>
                        <Icon size={14} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-navy-900">{n.title}</p>
                        <p className="truncate text-[11px] text-navy-500">{n.body}</p>
                        <p className="mt-0.5 text-[10px] text-navy-400">
                          {n.type === "upcoming_dose" ? formatTime(n.at, timezone) : relativeMinutes(n.at).label + " ago"}
                        </p>
                      </div>
                      {!n.read && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="border-t border-navy-900/[0.06] bg-navy-50/50 px-3.5 py-2">
            <Link to="/app/schedule" onClick={() => setOpen(false)} className="text-[11.5px] font-semibold text-brand-600 hover:underline">
              Open the schedule
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
