import { LogOut, Store } from "lucide-react";
import { signOut } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { getMyLocations, requireMembership } from "@/lib/auth/membership";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { BTabs } from "./b-tabs";
import { LocationSwitcher } from "./location-switcher";

/**
 * Version B's navigation (DECISIONS.md 102): a top bar with no sidebar; the tabs sit in it
 * from md up and in a bottom tab bar on a phone. Reads the session, so ShellNav renders it
 * inside the layout's <Suspense>.
 */
export async function BNav() {
  const membership = await requireMembership();
  const locations = await getMyLocations();
  const switcher = locations.length > 1 ? locations : null;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border bg-card md:px-8">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-2 md:max-w-6xl md:gap-6 md:px-0">
          {switcher ? (
            <LocationSwitcher
              locations={switcher}
              currentId={membership.locationId}
              variant="topbar"
              subtitle={ROLE_LABELS[membership.role]}
            />
          ) : (
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Store className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{membership.locationName}</p>
                <p className="text-xs text-muted-foreground">{ROLE_LABELS[membership.role]}</p>
              </div>
            </div>
          )}
          <BTabs role={membership.role} placement="top" />
          <form action={signOut}>
            <Button type="submit" variant="outline" className="px-3">
              <LogOut aria-hidden />
              Log out
            </Button>
          </form>
        </div>
      </header>
      <BTabs role={membership.role} placement="bottom" />
    </>
  );
}
