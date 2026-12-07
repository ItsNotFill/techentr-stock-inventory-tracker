import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/lib/db/rls";
import { susResponses, uxEvents, type MemberRole } from "@/lib/db/schema";
import { UX_EXPERIMENT } from "@/lib/experiments/assignments";
import { listTeam } from "@/lib/team";
import { AB_DEFAULT_PARTICIPANTS, participantEmail, SEED_USERS } from "@/scripts/seed/data";
import { buildAttempts, variantStats, type StatEvent, type VariantStats } from "./stats";

/**
 * Reports → Experiment (stage 8, DECISIONS.md 105): the location's events and
 * SUS answers, the stats per variant, and the two CSV exports. Owners only:
 * RLS shows other members nothing but their own rows.
 */

export type ResultsOptions = {
  /** Leave out the seeded demo and practice accounts and the location's owners (who run the sessions). */
  excludeDemoAndOwners: boolean;
};

type EventRow = StatEvent & { id: string; screen: string | null; meta: Record<string, string | number | boolean> };

export type ExperimentResults = {
  stats: VariantStats[];
  events: EventRow[];
  /** Participant label per user id: P01, P02, ... in order of their first event. No e-mails leave the app. */
  labels: Map<string, string>;
  excludedUsers: number;
};

/** The seeded demo accounts and the four A/B practice accounts (testA1 ... testB2). */
const DEMO_EMAILS = new Set(
  [...SEED_USERS.map((user) => user.email), ...AB_DEFAULT_PARTICIPANTS.map((p) => participantEmail(p.name))].map((email) =>
    email.toLowerCase(),
  ),
);

/** Users to leave out: demo and practice accounts, and owners of this location. Pure, for tests. */
export function excludedUserIds(team: { userId: string; email: string; role: MemberRole }[]): Set<string> {
  return new Set(
    team.filter((member) => member.role === "owner" || DEMO_EMAILS.has(member.email.toLowerCase())).map((member) => member.userId),
  );
}

/**
 * The results of one location or several (an owner's A/B test restaurants
 * together, DECISIONS.md 106). Each location is read through RLS, so only
 * locations the caller owns contribute anything.
 */
export async function getExperimentResults(
  tx: Tx,
  locationIdOrIds: string | string[],
  options: ResultsOptions,
): Promise<ExperimentResults> {
  const locationIds = Array.isArray(locationIdOrIds) ? locationIdOrIds : [locationIdOrIds];
  if (locationIds.length === 0) return { stats: variantStats([], []), events: [], labels: new Map(), excludedUsers: 0 };
  const allEvents = await tx
    .select({
      id: uxEvents.id,
      userId: uxEvents.userId,
      variant: uxEvents.variant,
      event: uxEvents.event,
      task: uxEvents.task,
      screen: uxEvents.screen,
      meta: uxEvents.meta,
      createdAt: uxEvents.createdAt,
    })
    .from(uxEvents)
    .where(and(inArray(uxEvents.locationId, locationIds), eq(uxEvents.experiment, UX_EXPERIMENT)))
    .orderBy(asc(uxEvents.createdAt));
  const allSus = await tx
    .select({ userId: susResponses.userId, variant: susResponses.variant, score: susResponses.score })
    .from(susResponses)
    .where(and(inArray(susResponses.locationId, locationIds), eq(susResponses.experiment, UX_EXPERIMENT)));

  const excluded = new Set<string>();
  if (options.excludeDemoAndOwners) {
    for (const locationId of locationIds) for (const id of excludedUserIds(await listTeam(tx, locationId))) excluded.add(id);
  }
  const events = allEvents.filter((event) => !excluded.has(event.userId));
  const sus = allSus.filter((row) => !excluded.has(row.userId)).map((row) => ({ variant: row.variant, score: Number(row.score) }));

  const labels = new Map<string, string>();
  for (const event of events) {
    if (!labels.has(event.userId)) labels.set(event.userId, `P${String(labels.size + 1).padStart(2, "0")}`);
  }
  const excludedUsers = new Set(allEvents.filter((event) => excluded.has(event.userId)).map((event) => event.userId)).size;
  return { stats: variantStats(events, sus), events, labels, excludedUsers };
}

/** One CSV field: quoted when it holds a comma, quote or line break. */
function csvField(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(rows: (string | number | null)[][]): string {
  return `${rows.map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`;
}

/** Raw events, one per line, with participant labels instead of user ids. */
export function eventsCsv(results: Pick<ExperimentResults, "events" | "labels">): string {
  return csv([
    ["event_id", "created_at", "participant", "variant", "event", "task", "screen", "meta"],
    ...results.events.map((event) => [
      event.id,
      event.createdAt.toISOString(),
      results.labels.get(event.userId) ?? "",
      event.variant,
      event.event,
      event.task,
      event.screen,
      Object.keys(event.meta).length ? JSON.stringify(event.meta) : "",
    ]),
  ]);
}

/** One line per participant and task: attempts, completions, errors and times in seconds. */
export function participantsCsv(results: Pick<ExperimentResults, "events" | "labels">): string {
  const attempts = buildAttempts(results.events);
  const rows = new Map<string, { participant: string; variant: string; task: string; attempts: number; completed: number; errors: number; seconds: number[] }>();
  for (const attempt of attempts) {
    const key = `${attempt.userId}|${attempt.task}`;
    const row = rows.get(key) ?? {
      participant: results.labels.get(attempt.userId) ?? "",
      variant: attempt.variant,
      task: attempt.task,
      attempts: 0,
      completed: 0,
      errors: 0,
      seconds: [],
    };
    row.attempts += 1;
    row.errors += attempt.errors;
    if (attempt.outcome === "completed") {
      row.completed += 1;
      if (attempt.durationMs !== null) row.seconds.push(attempt.durationMs / 1000);
    }
    rows.set(key, row);
  }
  const sorted = [...rows.values()].sort((a, b) => a.participant.localeCompare(b.participant) || a.task.localeCompare(b.task));
  return csv([
    ["participant", "variant", "task", "attempts", "completed", "errors", "first_completed_seconds", "fastest_seconds"],
    ...sorted.map((row) => [
      row.participant,
      row.variant,
      row.task,
      row.attempts,
      row.completed,
      row.errors,
      row.seconds.length ? row.seconds[0].toFixed(1) : null,
      row.seconds.length ? Math.min(...row.seconds).toFixed(1) : null,
    ]),
  ]);
}
