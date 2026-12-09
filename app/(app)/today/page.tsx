import type { Metadata } from "next";
import {
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FileUp,
  History,
  PackagePlus,
  ScanSearch,
  Trash2,
  Truck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { StoqLogo } from "@/components/brand/stoq-logo";
import { OwnerCharts } from "@/components/dashboard/owner-charts-section";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { JobCard } from "@/components/today/job-card";
import { NoDeliveryButton } from "@/components/today/no-delivery";
import { requireMembership } from "@/lib/auth/membership";
import { canManage } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { getTodayJobs, nextOpenJob, type TodayJobKey } from "@/lib/today";

export const metadata: Metadata = { title: "Today" };

type JobInfo = { icon: LucideIcon; title: string; description: string; href: string; managerOnly: boolean };

const JOBS: Record<TodayJobKey, JobInfo> = {
  import_sales: {
    icon: FileUp,
    title: "Import yesterday's sales",
    description: "Bring in yesterday's sales so the app knows what was used.",
    href: "/today/import",
    managerOnly: true,
  },
  log_deliveries: {
    icon: Truck,
    title: "Log deliveries",
    description: "Add what the suppliers brought today.",
    href: "/today/delivery",
    managerOnly: false,
  },
  count_stock: {
    icon: ClipboardCheck,
    title: "Count stock",
    description: "Count what is on the shelves.",
    href: "/today/count",
    managerOnly: false,
  },
  check_losses: {
    icon: ScanSearch,
    title: "Check losses",
    description: "See which ingredients lost the most money.",
    href: "/today/losses",
    managerOnly: true,
  },
};

const OTHER_TASKS = [
  { icon: Trash2, title: "Log waste", description: "Record what was thrown away.", href: "/waste", managerOnly: false },
  { icon: ClipboardList, title: "Approve counts", description: "Check the counts staff submitted.", href: "/count", managerOnly: true },
  {
    icon: PackagePlus,
    title: "Add ingredient",
    description: "Add something new to your stock list.",
    href: "/ingredients/new",
    managerOnly: true,
  },
  { icon: History, title: "Stock history", description: "See every change to an ingredient.", href: "/history", managerOnly: true },
] satisfies { icon: LucideIcon; title: string; description: string; href: string; managerOnly: boolean }[];

export default function TodayPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-2xl flex-col">
          <TodayLogo />
          <PageHeader title="Today" />
          <CardsSkeleton cards={3} />
        </div>
      }
    >
      <TodayContent />
    </Suspense>
  );
}

/** The StoQ logo above the restaurant name, with clear space below it. */
function TodayLogo() {
  return <StoqLogo width={104} className="mb-4" />;
}

async function TodayContent() {
  const membership = await requireMembership();
  const manager = canManage(membership.role);
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: membership.timezone }).format(
    now,
  );
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: membership.timezone });

  const all = await withUser((tx) => getTodayJobs(tx, membership.locationId, membership.timezone, now));
  // Staff only see the jobs they may do; the progress counts the jobs shown.
  const jobs = all.filter((job) => manager || !JOBS[job.key].managerOnly);
  const doneCount = jobs.filter((job) => job.doneAt).length;
  const next = nextOpenJob(jobs);
  const others = OTHER_TASKS.filter((task) => manager || !task.managerOnly);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div>
          <TodayLogo />
          <PageHeader title={membership.locationName} description={date} />
        </div>

        <section aria-label="Progress" className="flex flex-col gap-2">
          <p className="text-base font-semibold text-foreground">
            {doneCount} of {jobs.length} done
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={jobs.length}
            aria-valuenow={doneCount}
            aria-label="Jobs done today"
            className="h-3 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${jobs.length ? (doneCount / jobs.length) * 100 : 0}%` }}
            />
          </div>
        </section>

        <ul className="flex flex-col gap-4">
          {jobs.map((job) => {
            const info = JOBS[job.key];
            const noDelivery = job.key === "log_deliveries" && job.how === "no_delivery";
            return (
              <JobCard
                key={job.key}
                icon={info.icon}
                title={info.title}
                description={info.description}
                href={info.href}
                done={Boolean(job.doneAt)}
                doneLabel={noDelivery ? "No delivery today" : "Done"}
                linkLabel={noDelivery ? "Log a delivery" : undefined}
                doneTime={job.doneAt ? clock.format(job.doneAt) : undefined}
                highlighted={next === job.key}
                extra={job.key === "log_deliveries" && (!job.doneAt || noDelivery) ? <NoDeliveryButton marked={noDelivery} /> : undefined}
              />
            );
          })}
        </ul>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Other tasks</h2>
          <ul className="flex flex-col gap-2">
            {others.map(({ icon: Icon, title, description, href }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Icon className="size-5 shrink-0 text-primary" aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium text-foreground">{title}</span>
                    <span className="text-sm text-muted-foreground">{description}</span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {/* Owners only: the charts sit below the jobs (stage 9). */}
      {membership.role === "owner" ? <OwnerCharts locationId={membership.locationId} timezone={membership.timezone} version="B" /> : null}
    </div>
  );
}
