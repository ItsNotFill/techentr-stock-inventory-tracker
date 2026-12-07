"use server";

import { idSchema } from "@/lib/validation/ingredients";
import { clientEventSchema, screenName } from "@/lib/tracking/record";
import { track, trackIngredientOpened } from "@/lib/tracking/server";

// Event tracking for the A/B test (stage 8, DECISIONS.md 105). The browser
// says what happened; the server adds who, where and which variant. Bad input
// is dropped silently: tracking never shows an error to a tester.

export async function trackEvent(input: unknown): Promise<void> {
  const parsed = clientEventSchema.safeParse(input);
  if (!parsed.success) return;
  await track({ ...parsed.data, screen: parsed.data.screen ? screenName(parsed.data.screen) : null });
}

/** An ingredient page opened: completes find_top_loss when it is the largest loss of the last count. */
export async function trackIngredientOpenedAction(ingredientId: unknown, pathname: unknown): Promise<void> {
  const id = idSchema.safeParse(ingredientId);
  if (!id.success || typeof pathname !== "string") return;
  await trackIngredientOpened(id.data, screenName(pathname));
}
