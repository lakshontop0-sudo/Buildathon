import { describe, expect, it } from "vitest";

import { addDays, dateRange, localDateInTz, minutesOfDay, startOfIsoWeek, weekdayInTz, zonedDateTimeToUtc } from "../src/time.js";

describe("timezone maths", () => {
  it("converts a local wall-clock time in Asia/Kolkata to UTC (UTC+5:30)", () => {
    const utc = zonedDateTimeToUtc("2026-03-10", "08:00", "Asia/Kolkata");
    expect(utc.toISOString()).toBe("2026-03-10T02:30:00.000Z");
  });

  it("handles a US DST boundary", () => {
    // Before DST: UTC-5. After: UTC-4.
    const winter = zonedDateTimeToUtc("2026-01-15", "09:00", "America/New_York");
    const summer = zonedDateTimeToUtc("2026-07-15", "09:00", "America/New_York");
    expect(winter.toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(summer.toISOString()).toBe("2026-07-15T13:00:00.000Z");
  });

  it("keeps the local calendar date stable late at night", () => {
    // 23:30 IST on the 10th is 18:00 UTC on the 10th, but 20:00 IST on the
    // 10th is still the 10th locally while UTC is the same day too.
    const late = zonedDateTimeToUtc("2026-03-10", "23:30", "Asia/Kolkata");
    expect(localDateInTz(late, "Asia/Kolkata")).toBe("2026-03-10");
    expect(localDateInTz(late, "UTC")).toBe("2026-03-10");
  });

  it("computes the weekday in the patient's timezone", () => {
    expect(weekdayInTz("2026-03-10", "Asia/Kolkata")).toBe(2); // Tuesday
    expect(weekdayInTz("2026-03-15", "Asia/Kolkata")).toBe(0); // Sunday
  });

  it("builds date ranges and ISO week starts", () => {
    expect(dateRange("2026-03-10", 3)).toEqual(["2026-03-10", "2026-03-11", "2026-03-12"]);
    expect(startOfIsoWeek("2026-03-15")).toBe("2026-03-09"); // Sunday -> previous Monday
    expect(startOfIsoWeek("2026-03-10")).toBe("2026-03-09");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("parses times of day", () => {
    expect(minutesOfDay("08:30")).toBe(510);
    expect(minutesOfDay("00:00")).toBe(0);
  });
});
