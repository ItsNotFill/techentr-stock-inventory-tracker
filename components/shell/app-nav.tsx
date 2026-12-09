import { LogOut } from "lucide-react";
import { signOut } from "@/app/(auth)/actions";
import { StoqLogo, StoqMark } from "@/components/brand/stoq-logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getMyLocations, requireMembership } from "@/lib/auth/membership";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { LocationSwitcher } from "./location-switcher";
import { BottomTabs, SidebarLinks } from "./nav-links";
import { sidebarItemClass } from "./nav-style";

/**
 * The navigation around every signed-in screen: a dark green sidebar on
 * desktop; on a phone a light top bar and a dark green tab bar at the bottom.
 * It reads the session, so the layout renders it inside <Suspense>.
 */
export async function AppNav() {
  const membership = await requireMembership();
  const locations = await getMyLocations();
  const switcher = locations.length > 1 ? locations : null;

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-2 md:hidden">
        {switcher ? (
          <LocationSwitcher
            locations={switcher}
            currentId={membership.locationId}
            variant="topbar"
            subtitle={ROLE_LABELS[membership.role]}
          />
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            <StoqMark height={32} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{membership.locationName}</p>
              <p className="text-xs text-muted-foreground">{ROLE_LABELS[membership.role]}</p>
            </div>
          </div>
        )}
        <form action={signOut}>
          <Button type="submit" variant="outline" className="px-3">
            <LogOut aria-hidden />
            Log out
          </Button>
        </form>
      </header>

      <aside className="hidden w-64 shrink-0 bg-sidebar md:block">
        <div className="sticky top-0 flex h-dvh flex-col gap-6 overflow-y-auto p-4">
          {/* The logo, then (after clear space) the restaurant: name and who is signed in. */}
          <div className="flex flex-col gap-5 pt-2">
            <div className="px-1">
              <StoqLogo tone="on-dark" width={128} />
            </div>
            {switcher ? (
              <div className="flex">
                <LocationSwitcher
                  locations={switcher}
                  currentId={membership.locationId}
                  variant="sidebar"
                  subtitle={`${ROLE_LABELS[membership.role]}${membership.email ? ` · ${membership.email}` : ""}`}
                />
              </div>
            ) : (
              <div className="flex min-h-11 min-w-0 flex-col justify-center px-1">
                <p className="truncate text-sm font-semibold text-sidebar-title">{membership.locationName}</p>
                <p className="truncate text-xs text-sidebar-foreground">
                  {ROLE_LABELS[membership.role]}
                  {membership.email ? ` · ${membership.email}` : ""}
                </p>
              </div>
            )}
          </div>
          <div className="flex-1">
            <SidebarLinks role={membership.role} />
          </div>
          <form action={signOut} className="border-t border-sidebar-border pt-3">
            <button type="submit" className={sidebarItemClass()}>
              <LogOut className="size-[18px] shrink-0" aria-hidden />
              Log out
            </button>
          </form>
        </div>
      </aside>

      <BottomTabs role={membership.role} />
    </>
  );
}

export function AppNavSkeleton() {
  return (
    <>
      <div className="flex h-15 items-center gap-3 border-b border-border bg-card px-4 md:hidden">
        <StoqMark height={32} />
        <Skeleton className="h-5 w-40" />
      </div>
      <div className="hidden w-64 shrink-0 bg-sidebar md:block">
        <div className="flex h-dvh flex-col gap-3 p-4">
          {/* Same shape as the loaded header: logo, clear space, two lines of text. */}
          <div className="flex flex-col gap-5 pt-2">
            <div className="px-1">
              <StoqLogo tone="on-dark" width={128} />
            </div>
            <div className="flex min-h-11 flex-col justify-center gap-1.5 px-1">
              <Skeleton className="h-4 w-36 bg-sidebar-accent" />
              <Skeleton className="h-3 w-44 bg-sidebar-accent" />
            </div>
          </div>
          <Skeleton className="mt-3 h-9 w-full bg-sidebar-accent" />
          <Skeleton className="h-9 w-full bg-sidebar-accent" />
          <Skeleton className="h-9 w-full bg-sidebar-accent" />
        </div>
      </div>
    </>
  );
}
