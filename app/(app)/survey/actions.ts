"use server";

import { z } from "zod";
import { getCurrentMembership } from "@/lib/auth/membership";
import { withUser } from "@/lib/db/client";
import { getMyVariant } from "@/lib/experiments/current";
import { saveSusResponse, susAnswersSchema } from "@/lib/tracking/sus";

export type SurveyState = {
  ok: boolean;
  message?: string;
  /** Statement numbers (1 to 10) still without an answer. */
  missing?: number[];
};

const rawAnswersSchema = z.array(z.number().int().min(1).max(5).nullable()).length(10);

/**
 * Saves the signed-in user's ten answers. The user, restaurant and version
 * come from the session; the browser sends only the answers (null = not
 * answered yet).
 */
export async function submitSurveyAction(answers: (number | null)[]): Promise<SurveyState> {
  const raw = rawAnswersSchema.safeParse(answers);
  if (!raw.success) return { ok: false, message: "Please answer every statement." };
  const missing = raw.data.flatMap((answer, index) => (answer === null ? [index + 1] : []));
  if (missing.length > 0) return { ok: false, message: "Please answer every statement.", missing };
  const parsed = susAnswersSchema.safeParse(raw.data);
  if (!parsed.success) return { ok: false, message: "Please answer every statement." };

  const membership = await getCurrentMembership();
  const variant = await getMyVariant();
  if (!membership || !variant) return { ok: false, message: "Please sign in again." };
  try {
    await withUser((tx) =>
      saveSusResponse(tx, { userId: membership.userId, locationId: membership.locationId, variant, answers: parsed.data }),
    );
  } catch (error) {
    console.error("Saving the survey failed:", error);
    return { ok: false, message: "Could not save your answers. Please try again." };
  }
  return { ok: true };
}
