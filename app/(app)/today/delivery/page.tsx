import type { Metadata } from "next";
import { Suspense } from "react";
import { DeliveryFlow } from "@/components/today/delivery-flow";
import { CardsSkeleton } from "@/components/page-skeleton";
import { requireMembership } from "@/lib/auth/membership";
import { canManage } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { listEntryOptions } from "@/lib/ingredients";

export const metadata: Metadata = { title: "Log delivery" };

export default function DeliveryFlowPage() {
  return (
    <Suspense fallback={<CardsSkeleton cards={3} />}>
      <DeliveryContent />
    </Suspense>
  );
}

async function DeliveryContent() {
  const membership = await requireMembership();
  const options = await withUser((tx) => listEntryOptions(tx, membership.locationId));
  return <DeliveryFlow options={options} canManage={canManage(membership.role)} />;
}
