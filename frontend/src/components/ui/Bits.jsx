import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";

/* --------------------------------------------------------------- skeletons */
export function Skeleton({ className = "", style }) {
  return <div className={`skeleton ${className}`} style={style} />;
}

export function SkeletonCard({ lines = 3 }) {
  return (
    <div className="card p-5">
      <Skeleton className="h-4 w-1/3" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton key={i} className="h-3" style={{ width: `${90 - i * 12}%` }} />
        ))}
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={2} />)}
      </div>
      <SkeletonCard lines={6} />
    </div>
  );
}

/* ------------------------------------------------------------------ states */
export function EmptyState({ icon: Icon = Inbox, title, description, action, compact = false }) {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-8" : "py-14"}`}>
      <div className="mb-3 rounded-2xl bg-navy-50 p-3 text-navy-300 ring-1 ring-navy-900/5">
        <Icon size={22} strokeWidth={1.8} />
      </div>
      <p className="text-sm font-semibold text-navy-800">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-navy-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact = false }) {
  if (!error) return null;
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? "py-8" : "py-12"}`}>
      <div className="mb-3 rounded-2xl bg-red-50 p-3 text-red-500 ring-1 ring-red-100">
        <AlertTriangle size={22} />
      </div>
      <p className="text-sm font-semibold text-navy-900">Something went wrong</p>
      <p className="mt-1 max-w-md text-sm text-navy-500">{error.message}</p>
      {onRetry && (
        <button onClick={onRetry} className="btn-secondary btn-sm mt-4">
          <RefreshCw size={13} /> Try again
        </button>
      )}
    </div>
  );
}

export function InlineSpinner({ label }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-navy-500">
      <Loader2 size={14} className="animate-spin" /> {label}
    </span>
  );
}

/* ------------------------------------------------------------------ badges */
export const DOSE_TONES = {
  taken: "bg-mint-500/12 text-mint-600 ring-mint-500/25",
  pending: "bg-brand-500/10 text-brand-600 ring-brand-500/20",
  skipped: "bg-amber-500/12 text-amber-600 ring-amber-500/25",
  missed: "bg-red-500/10 text-red-600 ring-red-500/20",
  cancelled: "bg-navy-100 text-navy-500 ring-navy-900/10",
  superseded: "bg-navy-100 text-navy-400 ring-navy-900/10",
};

export function DoseBadge({ status, className = "" }) {
  const tone = DOSE_TONES[status] ?? DOSE_TONES.pending;
  return (
    <span className={`chip capitalize ${tone} ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}

export function Badge({ children, tone = "neutral", className = "" }) {
  const tones = {
    neutral: "bg-navy-100 text-navy-600 ring-navy-900/10",
    brand: "bg-brand-500/10 text-brand-600 ring-brand-500/20",
    success: "bg-mint-500/12 text-mint-600 ring-mint-500/25",
    warning: "bg-amber-500/12 text-amber-600 ring-amber-500/25",
    danger: "bg-red-500/10 text-red-600 ring-red-500/20",
    info: "bg-cyanbrand-500/10 text-cyanbrand-500 ring-cyanbrand-500/20",
  };
  return <span className={`chip ${tones[tone]} ${className}`}>{children}</span>;
}
