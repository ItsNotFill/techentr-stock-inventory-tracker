import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { requireMembership } from "@/lib/auth/membership";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Today" />
          <CardsSkeleton cards={1} />
        </>
      }
    >
      <TodayContent />
    </Suspense>
  );
}

async function TodayContent() {
  const membership = await requireMembership();
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: membership.timezone,
  }).format(new Date());

  return (
    <>
      <PageHeader title="Today" description={date} />
      <EmptyState
        icon={CalendarCheck}
        title="Your checklist is coming next"
        description="The jobs for today will be listed here."
      />
    </>
  );
}
