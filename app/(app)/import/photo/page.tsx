import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiptPhotoFlow } from "@/components/import/receipt-photo-flow";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/page-skeleton";
import { requireRole } from "@/lib/auth/membership";
import { MANAGER_ROLES } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { localDateOf } from "@/lib/imports/time";
import { listMenuItems } from "@/lib/menu";
import { MAX_RECEIPT_DAYS_BACK } from "@/lib/receipts/import";

export const metadata: Metadata = { title: "Import from a photo" };

export default function ImportPhotoPage() {
  return (
    <>
      <PageHeader
        title="Import from a photo"
        description="Take a photo of the till's end-of-day item report. Check the lines, then import."
        back={{ href: "/import", label: "Import sales" }}
      />
      <Suspense fallback={<TableSkeleton />}>
        <ImportPhotoContent />
      </Suspense>
    </>
  );
}

async function ImportPhotoContent() {
  const membership = await requireRole(MANAGER_ROLES);
  const items = await withUser((tx) => listMenuItems(tx, membership.locationId));
  const now = new Date();
  const day = (daysBack: number) => localDateOf(new Date(now.getTime() - daysBack * 86_400_000), membership.timezone);
  return (
    <ReceiptPhotoFlow
      menu={items
        .filter((item) => !item.isIgnored)
        .map((item) => ({ id: item.id, posName: item.posName, displayName: item.displayName }))}
      today={day(0)}
      yesterday={day(1)}
      earliest={day(MAX_RECEIPT_DAYS_BACK)}
    />
  );
}
