import type { Metadata } from "next";
import { FlaskConical, History, TrendingDown } from "lucide-react";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { HubLinks, type HubLink } from "@/components/shell/hub-links";
import { requireRole } from "@/lib/auth/membership";
import { isOwner, MANAGER_ROLES } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Reports" };

const DESCRIPTION = "What went missing and how stock moved.";

export default function ReportsPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Reports" description={DESCRIPTION} />
          <CardsSkeleton cards={2} />
        </>
      }
    >
      <ReportsContent />
    </Suspense>
  );
}

async function ReportsContent() {
  const membership = await requireRole(MANAGER_ROLES);
  const links: HubLink[] = [
    {
      href: "/unexplained-usage",
      title: "Unexplained usage",
      description: "Stock that went missing, in units and euros.",
      icon: TrendingDown,
    },
    { href: "/history", title: "Stock history", description: "Every movement of each ingredient.", icon: History },
  ];
  if (isOwner(membership.role)) {
    // /reports/experiment is built in a later task of stage 8; until then this link opens a 404.
    links.push({
      href: "/reports/experiment",
      title: "Experiment results",
      description: "How Version A and Version B compare.",
      icon: FlaskConical,
    });
  }
  return (
    <>
      <PageHeader title="Reports" description={DESCRIPTION} />
      <HubLinks links={links} />
    </>
  );
}
