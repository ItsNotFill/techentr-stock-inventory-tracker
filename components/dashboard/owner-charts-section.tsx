import { Suspense } from "react";
import { OwnerChartsSection } from "@/components/dashboard/owner-charts";
import { Skeleton } from "@/components/ui/skeleton";
import { withUser } from "@/lib/db/client";
import { getOwnerCharts } from "@/lib/dashboard/owner-charts";

async function OwnerChartsContent({ locationId, timezone, version }: { locationId: string; timezone: string; version: "A" | "B" }) {
  const data = await withUser((tx) => getOwnerCharts(tx, locationId, timezone));
  return <OwnerChartsSection data={data} version={version} />;
}

/** The owner's charts with their own loading skeleton. The caller checks the role: owners only. */
export function OwnerCharts(props: { locationId: string; timezone: string; version: "A" | "B" }) {
  return (
    <Suspense
      fallback={
        <section className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
          <Skeleton className="h-7 w-56" />
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-80 w-full" />
            ))}
          </div>
        </section>
      }
    >
      <OwnerChartsContent {...props} />
    </Suspense>
  );
}
