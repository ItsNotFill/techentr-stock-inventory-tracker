import type { Metadata } from "next";
import { Suspense } from "react";
import { CardsSkeleton } from "@/components/page-skeleton";
import { CountStockFlow } from "@/components/today/count-flow";
import { requireMembership } from "@/lib/auth/membership";
import { getCountSheet, listCounts } from "@/lib/counts";
import { withUser } from "@/lib/db/client";
import { listEntryOptions } from "@/lib/ingredients";

export const metadata: Metadata = { title: "Count stock" };

export default function CountFlowPage() {
  return (
    <Suspense fallback={<CardsSkeleton cards={3} />}>
      <CountContent />
    </Suspense>
  );
}

async function CountContent() {
  const membership = await requireMembership();
  const { options, draft } = await withUser(async (tx) => {
    const options = await listEntryOptions(tx, membership.locationId);
    const counts = await listCounts(tx, membership.locationId);
    const own = counts.find((count) => count.status === "draft" && count.countedBy === membership.userId);
    const sheet = own ? await getCountSheet(tx, membership.locationId, own.id) : null;
    // Only what the person typed themselves: the expected figures never leave the server (a blind count).
    const counted: Record<string, string> = {};
    for (const ingredient of sheet?.ingredients ?? []) {
      if (ingredient.countedQty !== null) counted[ingredient.id] = ingredient.countedQty;
    }
    return { options, draft: sheet && own ? { id: sheet.id, counted } : null };
  });
  return <CountStockFlow options={options} draft={draft} />;
}
