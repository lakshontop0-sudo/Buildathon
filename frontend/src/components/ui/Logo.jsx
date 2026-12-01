export function Logo({ size = 34, tone = "dark", withText = true, subtitle }) {
  // tone="light" means "for a dark background": light marks and white type.
  const onDark = tone === "light";
  return (
    <div className="flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
        <defs>
          <linearGradient id={`mt-grad-${size}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5b8cff" />
            <stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="17" fill={onDark ? "#ffffff" : "#0a182c"} />
        <rect x="26" y="13" width="12" height="38" rx="6" fill={`url(#mt-grad-${size})`} />
        <rect x="13" y="26" width="38" height="12" rx="6" fill={`url(#mt-grad-${size})`} opacity="0.92" />
      </svg>
      {withText && (
        <span className="leading-none">
          <span className={`block font-display text-[17px] font-extrabold tracking-tight ${onDark ? "text-white" : "text-navy-950"}`}>
            MED<span className={onDark ? "text-cyanbrand-300" : "text-brand-600"}>TRACK</span>
          </span>
          {subtitle && <span className={`text-[10px] font-medium ${onDark ? "text-white/45" : "text-navy-400"}`}>{subtitle}</span>}
        </span>
      )}
    </div>
  );
}
