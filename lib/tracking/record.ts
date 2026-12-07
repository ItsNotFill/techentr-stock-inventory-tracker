import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db/rls";
import { UX_EVENTS, UX_TASKS, uxEvents, type UxEvent, type UxTask, type Variant } from "@/lib/db/schema";
import { UX_EXPERIMENT } from "@/lib/experiments/assignments";

/**
 * Event tracking for the A/B test (stage 8, DECISIONS.md 105). Every event is
 * one row in ux_events, written as the signed-in user through RLS.
 */

export type EventInput = {
  userId: string;
  locationId: string;
  variant: Variant;
  event: UxEvent;
  task?: UxTask | null;
  screen?: string | null;
  meta?: Record<string, string | number | boolean>;
};

/** A task_started within this time of an open one is the same attempt (a refresh, a back-and-forth). */
export const OPEN_ATTEMPT_MS = 30 * 60 * 1000;

/**
 * Records one event. A task_started while an attempt of the same task is
 * still open (started under 30 minutes ago, not completed or abandoned since)
 * is skipped, so reloading a screen does not restart the clock. Returns
 * whether a row was written.
 */
export async function recordEvent(tx: Tx, input: EventInput, now = new Date()): Promise<boolean> {
  if (input.event === "task_started" && input.task && (await openAttemptStartedAt(tx, input.userId, input.task, now))) {
    return false;
  }
  await tx.insert(uxEvents).values({
    userId: input.userId,
    locationId: input.locationId,
    experiment: UX_EXPERIMENT,
    variant: input.variant,
    event: input.event,
    task: input.task ?? null,
    screen: input.screen ?? null,
    meta: input.meta ?? {},
    createdAt: now,
  });
  return true;
}

/** When the user's open attempt at a task started, or null when there is none. */
export async function openAttemptStartedAt(tx: Tx, userId: string, task: UxTask, now = new Date()): Promise<Date | null> {
  const [last] = await tx
    .select({ event: uxEvents.event, createdAt: uxEvents.createdAt })
    .from(uxEvents)
    .where(
      and(
        eq(uxEvents.userId, userId),
        eq(uxEvents.experiment, UX_EXPERIMENT),
        eq(uxEvents.task, task),
        inArray(uxEvents.event, ["task_started", "task_completed", "task_abandoned"]),
      ),
    )
    .orderBy(desc(uxEvents.createdAt))
    .limit(1);
  if (!last || last.event !== "task_started") return null;
  return now.getTime() - last.createdAt.getTime() < OPEN_ATTEMPT_MS ? last.createdAt : null;
}

/**
 * What the browser may send (trackEvent). task_completed is not in the list:
 * completions are recorded on the server, where the work is saved, so a
 * tester cannot finish a task by sending an event. `meta` is short keys with
 * short values (step numbers, step names, error codes), never personal data.
 */
const CLIENT_EVENTS = UX_EVENTS.filter((event) => event !== "task_completed") as [UxEvent, ...UxEvent[]];

export const clientEventSchema = z
  .object({
    event: z.enum(CLIENT_EVENTS),
    task: z.enum(UX_TASKS).nullish(),
    screen: z
      .string()
      .max(120)
      .regex(/^\/[A-Za-z0-9/_\-[\]]*$/)
      .nullish(),
    meta: z
      .record(z.string().regex(/^[a-z][a-z0-9_]{0,29}$/), z.union([z.string().max(60), z.number().finite(), z.boolean()]))
      .refine((meta) => Object.keys(meta).length <= 8, "Too many meta fields")
      .optional(),
  })
  .strict();

export type ClientEvent = z.infer<typeof clientEventSchema>;

/**
 * Screens are recorded as their route, with ids replaced by "[id]", so the
 * data says which screen without saying which record.
 */
export function screenName(pathname: string): string {
  return pathname
    .split("?")[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
    .slice(0, 120);
}
