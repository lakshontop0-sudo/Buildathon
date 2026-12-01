import { useMemo, useState } from "react";
import {
  Activity as ActivityIcon, Download, FileText, History, Loader2, PillIcon, ShieldCheck, Syringe, UserRound,
} from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { extrasService } from "../services/extrasService.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { EmptyState, ErrorState, PageSkeleton, Skeleton } from "../components/ui/Bits.jsx";
import { formatDateTime } from "../utils/datetime.js";

const ENTITY_META = {
  medicines: { icon: PillIcon, tone: "bg-brand-500/10 text-brand-600" },
  "dose-logs": { icon: Syringe, tone: "bg-mint-500/10 text-mint-600" },
  health: { icon: ActivityIcon, tone: "bg-cyanbrand-500/10 text-cyanbrand-500" },
  prescriptions: { icon: FileText, tone: "bg-amber-500/10 text-amber-600" },
  caregivers: { icon: UserRound, tone: "bg-purple-500/10 text-purple-600" },
};

export default function Activity() {
  const { timezone } = useAuth();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState("all");

  const audit = useAsync(() => extrasService.audit({ limit: 200 }), []);
  const rows = audit.data ?? [];

  const filtered = useMemo(
    () => (filter === "all" ? rows : rows.filter((r) => r.entity === filter)),
    [rows, filter]
  );

  const entities = useMemo(() => [...new Set(rows.map((r) => r.entity))], [rows]);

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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Activity</h2>
          <p className="mt-1 text-sm text-navy-500">
            Everything that changed, by whom and when. Written server-side on every change — the client cannot edit it.
          </p>
        </div>
        <button onClick={onExport} disabled={exporting} className="btn-secondary">
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download my data
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl bg-mint-500/[0.07] px-4 py-3 text-[12px] leading-relaxed text-mint-800 ring-1 ring-mint-500/20">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" />
        <span>
          The audit trail is append-only and never stores health values or passwords — only what was changed, by which
          account, and when. Restoring a backup is a database-level operation for an administrator, not something a
          button in the app can do.
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={() => setFilter("all")}
          className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${filter === "all" ? "bg-navy-950 text-white" : "bg-white text-navy-600 ring-1 ring-navy-900/10 hover:bg-navy-50"}`}
        >
          All
        </button>
        {entities.map((e) => (
          <button
            key={e}
            onClick={() => setFilter(e)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold capitalize transition-colors ${filter === e ? "bg-navy-950 text-white" : "bg-white text-navy-600 ring-1 ring-navy-900/10 hover:bg-navy-50"}`}
          >
            {e.replace(/-/g, " ")}
          </button>
        ))}
      </div>

      <section className="card overflow-hidden">
        {audit.loading ? (
          <div className="space-y-2 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : audit.error ? (
          <ErrorState error={audit.error} onRetry={audit.reload} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={History}
            title="No activity yet"
            description="Add a medicine, confirm a dose or record a reading and it will appear here."
          />
        ) : (
          <ol className="relative divide-y divide-navy-900/[0.05]">
            {filtered.map((row) => {
              const meta = ENTITY_META[row.entity] ?? { icon: ActivityIcon, tone: "bg-navy-100 text-navy-500" };
              const Icon = meta.icon;
              return (
                <li key={row.id} className="flex items-start gap-3 px-5 py-3.5">
                  <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${meta.tone}`}>
                    <Icon size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-navy-900">{row.summary}</p>
                    <p className="truncate text-[11px] text-navy-400">
                      {row.actorName ?? "—"} · {row.actorRole ?? "—"}
                      {row.entityId ? ` · record ${row.entityId.slice(0, 8)}` : ""}
                    </p>
                  </div>
                  <time className="shrink-0 text-[11px] text-navy-400">{formatDateTime(row.createdAt, timezone)}</time>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
