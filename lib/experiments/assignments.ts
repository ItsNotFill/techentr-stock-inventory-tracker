import { randomInt } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { isRlsViolation, isUniqueViolation } from "@/lib/db/errors";
import type { Tx } from "@/lib/db/rls";
import { experimentAssignments, type AssignmentSource, type Variant } from "@/lib/db/schema";

/** The one experiment so far: Version A (the current app) against Version B (DECISIONS.md 100). */
export const UX_EXPERIMENT = "ux-v1";

export const VARIANTS: readonly Variant[] = ["A", "B"];

/** A fair coin: A or B with equal chance, from a cryptographic source. */
export function drawVariant(): Variant {
  return VARIANTS[randomInt(VARIANTS.length)];
}

export class ExperimentError extends Error {}

/** The user's variant, or null when they have not been assigned yet. Through RLS. */
export async function findVariant(tx: Tx, userId: string, experiment = UX_EXPERIMENT): Promise<Variant | null> {
  const [row] = await tx
    .select({ variant: experimentAssignments.variant })
    .from(experimentAssignments)
    .where(and(eq(experimentAssignments.userId, userId), eq(experimentAssignments.experiment, experiment)));
  return row?.variant ?? null;
}

/**
 * The user's variant; on their first visit, a random draw that is kept from
 * then on. Two tabs opening at once both insert with ON CONFLICT DO NOTHING,
 * so the first draw wins and both read it back. Run as the user themselves.
 */
export async function getOrAssignVariant(
  tx: Tx,
  userId: string,
  experiment = UX_EXPERIMENT,
  draw: () => Variant = drawVariant,
): Promise<Variant> {
  const existing = await findVariant(tx, userId, experiment);
  if (existing) return existing;
  await tx
    .insert(experimentAssignments)
    .values({ userId, experiment, variant: draw(), source: "random" })
    .onConflictDoNothing();
  const assigned = await findVariant(tx, userId, experiment);
  if (!assigned) throw new ExperimentError("Could not assign a variant.");
  return assigned;
}

/**
 * An owner fixes someone's variant (Settings → Experiment, or the seed script
 * for test accounts). RLS allows it only for people in a location the caller
 * owns; anyone else's row is neither visible nor writable.
 */
export async function setVariant(tx: Tx, userId: string, variant: Variant, experiment = UX_EXPERIMENT): Promise<void> {
  const updated = await tx
    .update(experimentAssignments)
    .set({ variant, source: "override", assignedAt: new Date() })
    .where(and(eq(experimentAssignments.userId, userId), eq(experimentAssignments.experiment, experiment)))
    .returning({ userId: experimentAssignments.userId });
  if (updated.length > 0) return;
  // No row yet, or one RLS hides. A hidden row makes the insert fail on the
  // primary key; a row for someone the caller does not own fails the policy.
  try {
    await tx.insert(experimentAssignments).values({ userId, experiment, variant, source: "override" });
  } catch (error) {
    if (isRlsViolation(error) || isUniqueViolation(error)) {
      throw new ExperimentError("You can only set the version of people in your own restaurants.");
    }
    throw error;
  }
}

export type AssignmentRow = { userId: string; variant: Variant; source: AssignmentSource; assignedAt: Date };

/**
 * The assignments of these users that the caller may see: their own, and for
 * an owner everyone in their locations (Settings → Experiment). Users without
 * a row have not visited since the experiment started.
 */
export async function listAssignments(tx: Tx, userIds: string[], experiment = UX_EXPERIMENT): Promise<AssignmentRow[]> {
  if (userIds.length === 0) return [];
  return tx
    .select({
      userId: experimentAssignments.userId,
      variant: experimentAssignments.variant,
      source: experimentAssignments.source,
      assignedAt: experimentAssignments.assignedAt,
    })
    .from(experimentAssignments)
    .where(and(inArray(experimentAssignments.userId, userIds), eq(experimentAssignments.experiment, experiment)));
}

/** An owner resets someone's assignment: their next visit draws again. False when there was nothing to reset. */
export async function resetVariant(tx: Tx, userId: string, experiment = UX_EXPERIMENT): Promise<boolean> {
  const deleted = await tx
    .delete(experimentAssignments)
    .where(and(eq(experimentAssignments.userId, userId), eq(experimentAssignments.experiment, experiment)))
    .returning({ userId: experimentAssignments.userId });
  return deleted.length > 0;
}
