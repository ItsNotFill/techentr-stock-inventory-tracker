import "server-only";
import { getCurrentMembership } from "@/lib/auth/membership";
import { withUser } from "@/lib/db/client";
import type { UxTask } from "@/lib/db/schema";
import { getMyVariant } from "@/lib/experiments/current";
import { getLastCountLosses } from "@/lib/today";
import { recordEvent, type ClientEvent } from "./record";

/**
 * Tracking from server code: the user, location and variant come from the
 * session, never from the browser. Tracking must never break the app, so a
 * failure is logged and swallowed.
 */
export async function track(input: Omit<ClientEvent, "event"> & { event: ClientEvent["event"] | "task_completed" }): Promise<void> {
  try {
    const membership = await getCurrentMembership();
    const variant = await getMyVariant();
    if (!membership || !variant) return;
    await withUser((tx) =>
      recordEvent(tx, {
        userId: membership.userId,
        locationId: membership.locationId,
        variant,
        event: input.event,
        task: input.task ?? null,
        screen: input.screen ?? null,
        meta: input.meta,
      }),
    );
  } catch (error) {
    console.error("Tracking failed:", error);
  }
}

/** A task's work was saved (import confirmed, delivery logged, count submitted). */
export function trackCompleted(task: UxTask, screen?: string) {
  return track({ event: "task_completed", task, screen });
}

/** A task's save was refused (validation or a conflict); `code` says why, in a word. */
export function trackError(task: UxTask, code: string, screen?: string) {
  return track({ event: "task_error", task, screen, meta: { code: code.slice(0, 60) } });
}

/**
 * find_top_loss is done when the tester opens the page of the ingredient that
 * lost the most money in the last approved count (DECISIONS.md 105). Called
 * when an ingredient page opens; records task_completed only for that one.
 */
export async function trackIngredientOpened(ingredientId: string, screen: string): Promise<void> {
  try {
    const membership = await getCurrentMembership();
    if (!membership) return;
    const last = await withUser((tx) => getLastCountLosses(tx, membership.locationId, 1));
    if (last?.losses[0]?.ingredientId === ingredientId) await trackCompleted("find_top_loss", screen);
  } catch (error) {
    console.error("Tracking failed:", error);
  }
}
