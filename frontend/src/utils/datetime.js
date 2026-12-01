/**
 * Timezone handling.
 *
 * The backend sends `scheduledFor` as a UTC instant and every date-only field
 * ("startDate", "date", weekStart) as a *local calendar date* in the patient's
 * zone. Everything here renders in the patient's zone (profile.timezone), so a
 * UTC instant is never shown as if it were local time.
 */

export const DEFAULT_TZ = "Asia/Kolkata";

export function isValidTz(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function safeTz(tz) {
  return tz && isValidTz(tz) ? tz : DEFAULT_TZ;
}

/** "09:05" → "9:05 AM" */
export function formatTimeOfDay(hhmm) {
  if (!hhmm) return "";
  const [h, m] = String(hhmm).split(":").map(Number);
  if (Number.isNaN(h)) return hhmm;
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** A UTC instant → wall-clock time in `tz`. */
export function formatTime(iso, tz) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: safeTz(tz),
  });
}

/**
 * A UTC instant → "Mon, 1 Dec" in `tz`.
 * Options are whitelisted on purpose: passing an invalid value (e.g. `year: false`)
 * to Intl throws a RangeError and would blank the whole page.
 */
export function formatDate(iso, tz, opts = {}) {
  if (!iso) return "—";
  const { weekday = "short", year, month = "short", day = "numeric" } = opts;
  return new Date(iso).toLocaleDateString("en-GB", {
    day,
    month,
    ...(weekday ? { weekday } : {}),
    ...(year ? { year } : {}),
    timeZone: safeTz(tz),
  });
}

/** A date-only string "2026-12-01" → "1 Dec 2026" (no zone shift applied). */
export function formatDateOnly(dateStr, opts = {}) {
  if (!dateStr) return "—";
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: opts.year === false ? undefined : "numeric",
  });
}

export function formatDateTime(iso, tz) {
  if (!iso) return "—";
  return `${formatDate(iso, tz)}, ${formatTime(iso, tz)}`;
}

/** Today's calendar date in `tz`, as YYYY-MM-DD. */
export function todayInTz(tz) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parts; // en-CA yields YYYY-MM-DD
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Monday of the ISO week containing `dateStr`. */
export function startOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay() || 7; // Sunday -> 7
  dt.setDate(dt.getDate() - (day - 1));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function weekdayName(dateStr, style = "short") {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: style });
}

export function relativeMinutes(iso) {
  const diff = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const abs = Math.abs(diff);
  const unit =
    abs < 60 ? [abs, "min"] :
    abs < 60 * 24 ? [Math.round(abs / 60), "h"] :
    [Math.round(abs / (60 * 24)), "d"];
  return { diff, label: `${unit[0]} ${unit[1]}`, past: diff < 0 };
}

/** Greeting appropriate to the patient's local hour. */
export function greetingFor(tz) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: safeTz(tz), hour: "2-digit", hour12: false }).format(new Date())
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}

export function nowInTz(tz) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: safeTz(tz),
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());
}

/**
 * The UTC instants that bound a local calendar day in `tz`.
 *
 * The API treats `to` as exclusive and compares it against timestamptz values,
 * so a bare "2026-12-01" excludes everything that happened during that day.
 * Converting the local day boundaries to exact instants fixes that properly,
 * including for zones with a half-hour offset.
 */
export function localMidnightUtc(dateStr, tz) {
  const zone = safeTz(tz);
  const guess = new Date(`${dateStr}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(guess);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asIfUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  const offset = asIfUtc - guess.getTime();
  return new Date(guess.getTime() - offset);
}

/** `{ from, to }` as ISO instants covering the local dates from..to inclusive. */
export function dayRangeUtc(fromDate, toDate, tz) {
  const start = localMidnightUtc(fromDate, tz);
  const end = new Date(localMidnightUtc(addDays(toDate, 1), tz).getTime() - 1);
  return { from: start.toISOString(), to: end.toISOString() };
}
