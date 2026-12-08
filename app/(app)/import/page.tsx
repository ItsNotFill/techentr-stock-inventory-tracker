import { TrackOnMount } from "@/components/tracking/track";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { ImportFlow } from "@/components/import/import-flow";
import { ImportHistory } from "@/components/import/import-history";
import { PageHeader } from "@/components/page-header";
import { TableSkeleton } from "@/components/page-skeleton";
import { requireRole } from "@/lib/auth/membership";
import { MANAGER_ROLES } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { listImports } from "@/lib/imports";

export const metadata: Metadata = { title: "Import sales" };

export default function ImportPage() {
  return (
    <>
      <TrackOnMount event="task_started" task="import_sales" />
      <PageHeader
        title="Import sales"
        description="Upload a sales export from your POS. Each sale then uses stock through its recipe."
      >
        <Link href="/import/photo" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Import from a photo
        </Link>
      </PageHeader>
      <Suspense fallback={<TableSkeleton />}>
        <ImportContent />
      </Suspense>
    </>
  );
}

async function ImportContent() {
  const membership = await requireRole(MANAGER_ROLES);
  const imports = await withUser((tx) => listImports(tx, membership.locationId));
  return (
    <div className="flex flex-col gap-10">
      <ImportFlow timeZone={membership.timezone} />
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Import history</h2>
          <p className="text-sm text-muted-foreground">Every file you imported. Undo takes its sales out again.</p>
        </div>
        <ImportHistory imports={imports} timeZone={membership.timezone} />
      </section>
    </div>
  );
}
