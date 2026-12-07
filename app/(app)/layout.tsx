import { Suspense } from "react";
import { AppNavSkeleton } from "@/components/shell/app-nav";
import { ShellNav } from "@/components/shell/shell-nav";

// The signed-in shell. The navigation reads the session, so it streams in
// behind its own boundary; each page wraps its own data the same way.
// Version B (DECISIONS.md 102) is styled through the data-ux-variant attribute
// ShellNav sets: no sidebar, top bar above, tabs in the top bar from md up, a bottom tab bar
// on a phone (content then keeps room for it). Version A's classes are unchanged.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="group/shell flex min-h-dvh flex-1 flex-col md:flex-row has-data-[ux-variant=B]:md:flex-col">
      <Suspense fallback={<AppNavSkeleton />}>
        <ShellNav />
      </Suspense>
      {/* On a phone, room at the bottom so the tab bar never covers the end of the page. */}
      <main className="min-w-0 flex-1 px-4 pt-5 pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+2rem)] md:px-8 md:pt-8 md:pb-12 lg:px-10">
        <div className="mx-auto w-full max-w-6xl group-has-data-[ux-variant=B]/shell:max-w-md group-has-data-[ux-variant=B]/shell:md:max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
