import "server-only";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { withUserId } from "@/lib/db/client";
import type { Variant } from "@/lib/db/schema";
import { getOrAssignVariant } from "./assignments";

/**
 * The signed-in user's version of the app in the UX experiment, drawn at
 * random on their first visit and kept. Null when signed out. Cached for the
 * length of one request, so the shell and the page agree.
 */
export const getMyVariant = cache(async (): Promise<Variant | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  return withUserId(user.id, (tx) => getOrAssignVariant(tx, user.id));
});
