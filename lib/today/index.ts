import Decimal from "decimal.js";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db/rls";
import { countSessions, dailyJobMarks, deliveries, salesImports, type DailyJob } from "@/lib/db/schema";
import { localDateOf, zonedTimeToUtc } from "@/lib/imports/time";
import { formatMoney } from "@/lib/units";
import { getCountReport, listApprovedCounts, type ReportLine } from "@/lib/variance";

/**
 * Version B's Today checklist (stage 8, DECISIONS.md 105): the day's four
 * jobs, in order, each ticked from real data for the location's local day.
 */

export const TODAY_JOBS = ["import_sales", "log_deliveries", "count_stock", "check_losses"] as const;
export type TodayJobKey = (typeof TODAY_JOBS)[number];

export type TodayJob = {
  key: TodayJobKey;
  /** When it was done today, or null. */
  doneAt: Date | null;
  /** How it was done: "no_delivery" when deliveries were ticked off with "No delivery today". */
  how: "data" | "no_delivery" | "marked" | null;
};

/** The location's local day of `now` ("2026-12-07") and the UTC instants it starts and ends at. */
export function localDay(now: Date, timeZone: string): { day: string; start: Date; end: Date } {
  const day = localDateOf(now, timeZone);
  const [year, month, date] = day.split("-").map(Number);
  const start = zonedTimeToUtc({ year, month, day: date, hour: 0, minute: 0, second: 0 }, timeZone);
  // The next calendar day, built in UTC so month and year ends roll over.
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  const end = zonedTimeToUtc(
    { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: 0, minute: 0, second: 0 },
    timeZone,
  );
  return { day, start, end };
}

/** The four jobs with today's ticks. Through RLS, as the signed-in member. */
export async function getTodayJobs(tx: Tx, locationId: string, timeZone: string, now = new Date()): Promise<TodayJob[]> {
  const { day, start, end } = localDay(now, timeZone);

  const [lastImport] = await tx
    .select({ at: salesImports.confirmedAt })
    .from(salesImports)
    .where(
      and(
        eq(salesImports.locationId, locationId),
        eq(salesImports.status, "confirmed"),
        gte(salesImports.confirmedAt, start),
        lt(salesImports.confirmedAt, end),
      ),
    )
    .orderBy(desc(salesImports.confirmedAt))
    .limit(1);

  const [lastDelivery] = await tx
    .select({ at: deliveries.confirmedAt })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.locationId, locationId),
        eq(deliveries.status, "confirmed"),
        gte(deliveries.confirmedAt, start),
        lt(deliveries.confirmedAt, end),
      ),
    )
    .orderBy(desc(deliveries.confirmedAt))
    .limit(1);

  const [lastCount] = await tx
    .select({ at: countSessions.submittedAt })
    .from(countSessions)
    .where(
      and(
        eq(countSessions.locationId, locationId),
        inArray(countSessions.status, ["submitted", "approved"]),
        gte(countSessions.submittedAt, start),
        lt(countSessions.submittedAt, end),
      ),
    )
    .orderBy(desc(countSessions.submittedAt))
    .limit(1);

  const marks = await tx
    .select({ job: dailyJobMarks.job, at: dailyJobMarks.createdAt })
    .from(dailyJobMarks)
    .where(and(eq(dailyJobMarks.locationId, locationId), eq(dailyJobMarks.day, day)));
  const mark = (job: DailyJob) => marks.find((row) => row.job === job)?.at ?? null;

  const noDelivery = mark("no_delivery");
  const lossesChecked = mark("losses_checked");
  return [
    { key: "import_sales", doneAt: lastImport?.at ?? null, how: lastImport ? "data" : null },
    lastDelivery?.at
      ? { key: "log_deliveries", doneAt: lastDelivery.at, how: "data" }
      : { key: "log_deliveries", doneAt: noDelivery, how: noDelivery ? "no_delivery" : null },
    { key: "count_stock", doneAt: lastCount?.at ?? null, how: lastCount ? "data" : null },
    { key: "check_losses", doneAt: lossesChecked, how: lossesChecked ? "marked" : null },
  ];
}

/** The first job not done yet, in the checklist's order, or null when all four are done. */
export function nextOpenJob(jobs: TodayJob[]): TodayJobKey | null {
  return jobs.find((job) => !job.doneAt)?.key ?? null;
}

/** Marks a job for the location's local day ("No delivery today", "Losses checked"). Idempotent. */
export async function markDailyJob(tx: Tx, locationId: string, userId: string, job: DailyJob, timeZone: string, now = new Date()) {
  const { day } = localDay(now, timeZone);
  await tx.insert(dailyJobMarks).values({ locationId, day, job, userId }).onConflictDoNothing();
}

/** Clears a job's mark for today (for example "No delivery today" pressed by mistake). */
export async function unmarkDailyJob(tx: Tx, locationId: string, job: DailyJob, timeZone: string, now = new Date()) {
  const { day } = localDay(now, timeZone);
  await tx
    .delete(dailyJobMarks)
    .where(and(eq(dailyJobMarks.locationId, locationId), eq(dailyJobMarks.day, day), eq(dailyJobMarks.job, job)));
}

export type TopLoss = {
  ingredientId: string;
  ingredientName: string;
  /** Euros, negative. */
  lostValue: string;
  /** Base units, negative. */
  missingQty: string;
  baseUnit: ReportLine["baseUnit"];
  /** One plain sentence for Check losses. */
  explanation: string;
};

export type LastCountLosses = { sessionId: string; submittedAt: Date; losses: TopLoss[] };

const QTY_FORMAT = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });

/** "2,400 g", "1.5 units": a quantity in its base unit, for a sentence. */
function formatQty(qty: Decimal, unit: ReportLine["baseUnit"]): string {
  const text = QTY_FORMAT.format(qty.toNumber());
  if (unit === "unit") return `${text} ${qty.eq(1) ? "unit" : "units"}`;
  return `${text} ${unit}`;
}

/**
 * The ingredients that lost the most money in the last approved count, most
 * first: only real losses (below zero), opening counts left out. Null when
 * there is no approved count yet.
 */
export async function getLastCountLosses(tx: Tx, locationId: string, limit = 3): Promise<LastCountLosses | null> {
  const [last] = await listApprovedCounts(tx, locationId, 1);
  if (!last) return null;
  const report = await getCountReport(tx, locationId, last.sessionId);
  if (!report) return null;
  return { sessionId: last.sessionId, submittedAt: last.submittedAt, losses: topLosses(report.lines, limit) };
}

/** The `limit` lines with the largest loss in euros, most first. Ties go by name. Pure, for tests. */
export function topLosses(lines: ReportLine[], limit = 3): TopLoss[] {
  return lines
    .filter((line) => !line.isOpening && new Decimal(line.differenceValue).lt(0))
    .sort((a, b) => new Decimal(a.differenceValue).cmp(b.differenceValue) || a.ingredientName.localeCompare(b.ingredientName))
    .slice(0, limit)
    .map((line) => {
      const missing = new Decimal(line.differenceQty).neg();
      return {
        ingredientId: line.ingredientId,
        ingredientName: line.ingredientName,
        lostValue: line.differenceValue,
        missingQty: line.differenceQty,
        baseUnit: line.baseUnit,
        explanation: `${formatQty(missing, line.baseUnit)} less on the shelf than the sales, deliveries and waste explain: about ${formatMoney(new Decimal(line.differenceValue).neg().toFixed(2))} gone.`,
      };
    });
}
