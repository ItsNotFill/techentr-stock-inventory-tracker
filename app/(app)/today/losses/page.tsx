import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LossesFlow } from "@/components/today/losses-flow";
import { CardsSkeleton } from "@/components/page-skeleton";
import { requireMembership } from "@/lib/auth/membership";
import { canManage } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { getLastCountLosses } from "@/lib/today";

export const metadata: Metadata = { title: "Check losses" };

export default function LossesPage() {
  return (
    <Suspense fallback={<CardsSkeleton cards={3} />}>
      <LossesContent />
    </Suspense>
  );
}

async function LossesContent() {
  const membership = await requireMembership();
  if (!canManage(membership.role)) redirect("/today");
  const result = await withUser((tx) => getLastCountLosses(tx, membership.locationId, 3));
  const countDate = result
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: membership.timezone }).format(result.submittedAt)
    : null;
  return <LossesFlow sessionId={result?.sessionId ?? null} countDate={countDate} losses={result?.losses ?? []} />;
}
