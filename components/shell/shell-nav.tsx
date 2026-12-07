import { getMyVariant } from "@/lib/experiments/current";
import { AppNav } from "./app-nav";
import { BNav } from "./b-nav";
import { TrackScreenViews } from "@/components/tracking/track";

/**
 * Picks the navigation for the user's version of the app in the UX
 * experiment (stage 8, DECISIONS.md 100 and 101). This is the one place the
 * shell reads the variant: on a user's first visit it is drawn at random and
 * kept. Pages that need it call getMyVariant() too, which is cached for the
 * request, so they always agree with the shell.
 *
 * The wrapper is `display: contents`, so Version A's layout is unchanged; its
 * data-ux-variant attribute lets the layout style Version B without reading the
 * variant a second time.
 */
export async function ShellNav() {
  const variant = (await getMyVariant()) ?? "A";
  return (
    <div className="contents" data-ux-variant={variant}>
      <TrackScreenViews />
      {variant === "B" ? <BNav /> : <AppNav />}
    </div>
  );
}
