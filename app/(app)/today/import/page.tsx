import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CardsSkeleton } from "@/components/page-skeleton";
import { ImportSalesFlow } from "@/components/today/import-flow";
import { requireMembership } from "@/lib/auth/membership";
import { canManage } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Import sales" };

export default function ImportFlowPage() {
  return (
    <Suspense fallback={<CardsSkeleton cards={3} />}>
      <ImportContent />
    </Suspense>
  );
}

async function ImportContent() {
  const membership = await requireMembership();
  if (!canManage(membership.role)) redirect("/today");
  return <ImportSalesFlow timeZone={membership.timezone} />;
}
