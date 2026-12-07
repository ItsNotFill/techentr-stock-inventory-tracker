import { toDecimal } from "@/lib/units";

/** Pure helpers for the owner charts: week buckets and percentages. */

export const CHART_WEEKS = 8;

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The local calendar date ("YYYY-MM-DD") and weekday (0 = Sunday) of an instant in a timezone. */
function localDate(now: Date, timeZone: string): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: DAY_NAMES.indexOf(get("weekday")),
  };
}

/**
 * The Monday dates ("YYYY-MM-DD", oldest first) of the last `count` weeks,
 * the current week included, weeks starting on Monday in the location's timezone.
 */
export function weekStarts(now: Date, timeZone: string, count = CHART_WEEKS): string[] {
  const { year, month, day, weekday } = localDate(now, timeZone);
  const sinceMonday = (weekday + 6) % 7;
  // Calendar arithmetic in UTC, so daylight-saving changes cannot shift a date.
  const monday = Date.UTC(year, month - 1, day - sinceMonday);
  return Array.from({ length: count }, (_, index) => new Date(monday - (count - 1 - index) * 7 * 86_400_000).toISOString().slice(0, 10));
}

/** "6 Oct" for a week start. */
export function weekLabel(weekStart: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${weekStart}T00:00:00Z`));
}

/** Part as a percentage of whole, one decimal ("31.5"); null when there is no whole to compare with. */
export function percentOf(part: string, whole: string): string | null {
  const total = toDecimal(whole);
  if (total.lte(0)) return null;
  return toDecimal(part).div(total).times(100).toDecimalPlaces(1).toFixed(1);
}
