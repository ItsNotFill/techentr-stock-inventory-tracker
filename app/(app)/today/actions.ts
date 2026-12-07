"use server";

import { revalidatePath } from "next/cache";
import { checkRole } from "@/lib/auth/membership";
import { ALL_ROLES, MANAGER_ROLES } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { markDailyJob, unmarkDailyJob } from "@/lib/today";

// Server Actions of Version B's Today checklist. The role is checked again
// here; the marks go through the RLS client.

type Result = { ok: boolean; message?: string };
const DENIED: Result = { ok: false, message: "You do not have permission to do this." };

/** "No delivery today": ticks Log deliveries without a delivery. Anyone on the team. */
export async function markNoDeliveryAction(): Promise<Result> {
  const membership = await checkRole(ALL_ROLES);
  if (!membership) return DENIED;
  await withUser((tx) => markDailyJob(tx, membership.locationId, membership.userId, "no_delivery", membership.timezone));
  revalidatePath("/today");
  return { ok: true };
}

/** Undo for "No delivery today", pressed by mistake. */
export async function unmarkNoDeliveryAction(): Promise<Result> {
  const membership = await checkRole(ALL_ROLES);
  if (!membership) return DENIED;
  await withUser((tx) => unmarkDailyJob(tx, membership.locationId, "no_delivery", membership.timezone));
  revalidatePath("/today");
  return { ok: true };
}

/** The end of Check losses: ticks it on Today. Managers and owners. */
export async function markLossesCheckedAction(): Promise<Result> {
  const membership = await checkRole(MANAGER_ROLES);
  if (!membership) return DENIED;
  await withUser((tx) => markDailyJob(tx, membership.locationId, membership.userId, "losses_checked", membership.timezone));
  revalidatePath("/today");
  return { ok: true };
}
