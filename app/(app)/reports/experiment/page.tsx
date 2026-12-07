import type { Metadata } from "next";
import { Download, FlaskConical, TriangleAlert } from "lucide-react";
import { eq } from "drizzle-orm";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { IncludeSwitch } from "@/components/experiment/include-switch";
import { MedianChart } from "@/components/experiment/median-chart";
import { TaskTable } from "@/components/experiment/task-table";
import { MetricGrid, MetricCard } from "@/components/metric-card";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getMyLocations, requireRole } from "@/lib/auth/membership";
import { OWNER_ROLES } from "@/lib/auth/roles";
import { getMyVariant } from "@/lib/experiments/current";
import { withUser } from "@/lib/db/client";
import { organizations } from "@/lib/db/schema";
import { getExperimentResults } from "@/lib/tracking/results";
import { MIN_USERS_PER_VARIANT } from "@/lib/tracking/stats";

export const metadata: Metadata = { title: "Experiment results" };

const DESCRIPTION = "How Version A and Version B compare, task by task.";

export default function ExperimentResultsPage(props: PageProps<"/reports/experiment">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Experiment results" description={DESCRIPTION} back={{ href: "/reports", label: "Reports" }} />
          <CardsSkeleton cards={2} />
        </>
      }
    >
      <ExperimentResultsContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function ExperimentResultsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const membership = await requireRole(OWNER_ROLES);
  // /reports is Version B's hub; Version A reaches this screen from Settings.
  const back = (await getMyVariant()) === "B" ? { href: "/reports", label: "Reports" } : { href: "/settings", label: "Settings" };
  const params = await searchParams;
  const leaveOut = params.include !== "all";
  const locationIds = (await getMyLocations())
    .filter((location) => location.organizationId === membership.organizationId && location.role === "owner")
    .map((location) => location.locationId);
  const { results, organizationName } = await withUser(async (tx) => {
    const [organization] = await tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, membership.organizationId));
    return {
      results: await getExperimentResults(tx, locationIds, { excludeDemoAndOwners: leaveOut }),
      organizationName: organization?.name ?? "your organization",
    };
  });
  const [a, b] = results.stats;
  const query = leaveOut ? "" : "&include=all";
  const tooFew = results.stats.some((stat) => stat.users < MIN_USERS_PER_VARIANT);

  return (
    <>
      <PageHeader title="Experiment results" description={DESCRIPTION} back={back}>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" asChild>
            <a href={`/reports/experiment/export?file=events${query}`}>
              <Download aria-hidden /> Download events (CSV)
            </a>
          </Button>
          <Button variant="outline" className="min-h-11" asChild>
            <a href={`/reports/experiment/export?file=participants${query}`}>
              <Download aria-hidden /> Download per-person summary (CSV)
            </a>
          </Button>
        </div>
      </PageHeader>
      <div className="flex flex-col gap-6">
        <p className="-mb-2 text-sm text-muted-foreground">All restaurants of {organizationName} that you own.</p>
        <IncludeSwitch leaveOut={leaveOut} />
        {results.events.length === 0 ? (
          <EmptyState
            icon={FlaskConical}
            title="No test sessions yet"
            description={
              <>
                Give each tester their own account, let them work through the four tasks, then open /survey for the usability questions.
                The steps are in docs/ab-test/protocol.md.
                {results.excludedUsers > 0 && leaveOut
                  ? ` ${results.excludedUsers} demo or owner ${results.excludedUsers === 1 ? "account has" : "accounts have"} events that are left out.`
                  : ""}
              </>
            }
          />
        ) : (
          <>
            {tooFew ? (
              <Alert variant="warning">
                <TriangleAlert aria-hidden />
                <AlertTitle>Too few users for a reliable conclusion</AlertTitle>
                <AlertDescription>
                  Version A has {a.users} {a.users === 1 ? "person" : "people"} and Version B has {b.users}. Aim for at least{" "}
                  {MIN_USERS_PER_VARIANT} in each.
                </AlertDescription>
              </Alert>
            ) : null}
            <MetricGrid aria-label="People and usability score per version">
              <MetricCard label="Version A: people" value={a.users} />
              <MetricCard label="Version B: people" value={b.users} />
              <MetricCard
                label="Version A: usability score"
                value={a.susAverage === null ? "—" : a.susAverage.toFixed(1)}
                note={`${a.susResponses} ${a.susResponses === 1 ? "answer" : "answers"}`}
              />
              <MetricCard
                label="Version B: usability score"
                value={b.susAverage === null ? "—" : b.susAverage.toFixed(1)}
                note={`${b.susResponses} ${b.susResponses === 1 ? "answer" : "answers"}`}
              />
            </MetricGrid>
            <TaskTable stats={results.stats} />
            <MedianChart stats={results.stats} />
          </>
        )}
      </div>
    </>
  );
}
