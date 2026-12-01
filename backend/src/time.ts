/**
 * Timezone-safe date maths.
 *
 * Every medicine timing is a LOCAL wall-clock time ("08:00") in the patient's
 * timezone; dose rows are stored as UTC instants. Getting this wrong is how a
 * dose shows up a day early or late, so all conversions live in one place and
 * are covered by tests (tests/time.test.ts).
 */

const partsCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    partsCache.set(tz, f);
  }
  return f;
}

function partsOf(at: Date, tz: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of formatter(tz).formatToParts(at)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

/** Offset of `tz` from UTC at instant `at`, in minutes (east positive). */
export function offsetMinutes(at: Date, tz: string): number {
  const p = partsOf(at, tz);
  const hour = Number(p.hour) % 24;
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    hour,
    Number(p.minute),
    Number(p.second),
  );
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** Calendar date (YYYY-MM-DD) that `at` falls on in `tz`. */
export function localDateInTz(at: Date, tz: string): string {
  const p = partsOf(at, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 0 = Sunday ... 6 = Saturday, in `tz`. */
export function weekdayInTz(dateISO: string, tz: string): number {
  const noon = zonedDateTimeToUtc(dateISO, "12:00", tz);
  return WEEKDAY[partsOf(noon, tz).weekday ?? "Sun"] ?? 0;
}

/** Convert a local wall-clock date + "HH:MM" in `tz` into the UTC instant. */
export function zonedDateTimeToUtc(dateISO: string, timeHHMM: string, tz: string): Date {
  const [y, mo, d] = dateISO.split("-").map(Number) as [number, number, number];
  const [h, mi] = (timeHHMM.split(":").map(Number) as [number, number]);
  const naive = Date.UTC(y, mo - 1, d, h, mi, 0, 0);
  // First pass, then a second pass so DST boundaries settle on the right offset.
  const first = naive - offsetMinutes(new Date(naive), tz) * 60_000;
  const second = naive - offsetMinutes(new Date(first), tz) * 60_000;
  return new Date(second);
}

export function addDays(dateISO: string, days: number): string {
  const [y, mo, d] = dateISO.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, mo - 1, d + days));
  return next.toISOString().slice(0, 10);
}

/** Inclusive list of calendar dates starting at `startISO`. */
export function dateRange(startISO: string, days: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i += 1) out.push(addDays(startISO, i));
  return out;
}

/** Monday of the ISO week containing `dateISO`. */
export function startOfIsoWeek(dateISO: string): string {
  const [y, mo, d] = dateISO.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const dow = dt.getUTCDay(); // 0 = Sunday
  const delta = dow === 0 ? -6 : 1 - dow;
  return addDays(dateISO, delta);
}

/** "HH:MM" -> minutes since midnight. */
export function minutesOfDay(timeHHMM: string): number {
  const [h, m] = timeHHMM.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

export function minutesBetween(a: Date | string, b: Date | string): number {
  const from = typeof a === "string" ? Date.parse(a) : a.getTime();
  const to = typeof b === "string" ? Date.parse(b) : b.getTime();
  return Math.round((to - from) / 60_000);
}
