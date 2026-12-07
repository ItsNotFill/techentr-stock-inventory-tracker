"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackEvent, trackIngredientOpenedAction } from "@/app/(app)/tracking-actions";
import type { UxTask } from "@/lib/db/schema/experiments";

/**
 * Invisible: records one event when the screen opens (stage 8, DECISIONS.md
 * 105). Earlier screens stay mounted while hidden, so it fires once per visit,
 * not on every render.
 */
export function TrackOnMount({ event, task, meta }: { event: "task_started" | "step_viewed" | "screen_view"; task?: UxTask; meta?: Record<string, string | number | boolean> }) {
  const pathname = usePathname();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void trackEvent({ event, task, screen: pathname, meta });
  }, [event, task, pathname, meta]);
  return null;
}

/** Invisible: on an ingredient's page, lets the server complete find_top_loss when it is the top loss. */
export function TrackIngredientOpened({ ingredientId }: { ingredientId: string }) {
  const pathname = usePathname();
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (sent.current === ingredientId) return;
    sent.current = ingredientId;
    void trackIngredientOpenedAction(ingredientId, pathname);
  }, [ingredientId, pathname]);
  return null;
}

/** Invisible, in the shell: a screen_view for every screen the user goes to, in both versions. */
export function TrackScreenViews() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    void trackEvent({ event: "screen_view", screen: pathname });
  }, [pathname]);
  return null;
}
