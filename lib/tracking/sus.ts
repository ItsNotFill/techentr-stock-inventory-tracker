import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db/rls";
import { susResponses, type Variant } from "@/lib/db/schema";
import { UX_EXPERIMENT } from "@/lib/experiments/assignments";
import { susScore } from "./stats";

/**
 * System Usability Scale after a test session (stage 8, DECISIONS.md 105).
 * The ten statements, in the standard order (Brooke, 1996), worded for this
 * app. Odd statements are positive, even ones negative.
 */
export const SUS_STATEMENTS = [
  "I think that I would like to use this app frequently.",
  "I found the app unnecessarily complex.",
  "I thought the app was easy to use.",
  "I think that I would need the support of a technical person to be able to use this app.",
  "I found the various functions in this app were well integrated.",
  "I thought there was too much inconsistency in this app.",
  "I would imagine that most people would learn to use this app very quickly.",
  "I found the app very cumbersome to use.",
  "I felt very confident using the app.",
  "I needed to learn a lot of things before I could get going with this app.",
] as const;

export const susAnswersSchema = z.array(z.number().int().min(1).max(5)).length(10);

/** Saves (or replaces) the signed-in user's answers with their score. Returns the score. */
export async function saveSusResponse(
  tx: Tx,
  input: { userId: string; locationId: string; variant: Variant; answers: number[] },
): Promise<number> {
  const answers = susAnswersSchema.parse(input.answers);
  const score = susScore(answers);
  await tx
    .insert(susResponses)
    .values({ userId: input.userId, experiment: UX_EXPERIMENT, locationId: input.locationId, variant: input.variant, answers, score: score.toFixed(1) })
    .onConflictDoUpdate({
      target: [susResponses.userId, susResponses.experiment],
      set: { locationId: input.locationId, variant: input.variant, answers, score: score.toFixed(1), createdAt: new Date() },
    });
  return score;
}

/** Whether the user has answered already (the form then says so and offers to answer again). */
export async function hasAnsweredSus(tx: Tx, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ userId: susResponses.userId })
    .from(susResponses)
    .where(and(eq(susResponses.userId, userId), eq(susResponses.experiment, UX_EXPERIMENT)));
  return Boolean(row);
}
