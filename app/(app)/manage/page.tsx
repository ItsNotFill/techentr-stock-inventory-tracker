import type { Metadata } from "next";
import { Suspense } from "react";
import { FileUp, MapPin } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { CardsSkeleton } from "@/components/page-skeleton";
import { HubLinks, type HubLink } from "@/components/shell/hub-links";
import { NAV_ITEMS } from "@/components/shell/nav-items";
import { requireRole } from "@/lib/auth/membership";
import { isOwner, MANAGER_ROLES } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Setup" };

const DESCRIPTION = "Ingredients, recipes, suppliers and the restaurant itself.";

export default function ManagePage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Setup" description={DESCRIPTION} />
          <CardsSkeleton cards={3} />
        </>
      }
    >
      <ManageContent />
    </Suspense>
  );
}

const navItem = (href: string) => NAV_ITEMS.find((item) => item.href === href)!;

async function ManageContent() {
  const membership = await requireRole(MANAGER_ROLES);
  const fromNav = (href: string, description: string, title?: string): HubLink => {
    const item = navItem(href);
    return { href, title: title ?? item.label, description, icon: item.icon };
  };
  const links: HubLink[] = [
    fromNav("/ingredients", "What you stock, pack sizes and costs."),
    fromNav("/menu", "Menu items and what goes in each dish.", "Menu and recipes"),
    fromNav("/prep", "Sauces, dough and other things made in house."),
    fromNav("/suppliers", "Who you buy from."),
    fromNav("/orders", "What to order and orders placed."),
    fromNav("/unmapped", "Sold items that have no recipe yet."),
    { href: "/setup", title: "Import ingredients and recipes", description: "Set up from two CSV files.", icon: FileUp },
  ];
  if (isOwner(membership.role)) {
    links.push({ href: "/locations", title: "Locations", description: "Your restaurants and their details.", icon: MapPin });
    links.push(fromNav("/settings", "Team and restaurant details."));
  }
  return (
    <>
      <PageHeader title="Setup" description={DESCRIPTION} />
      <HubLinks links={links} />
    </>
  );
}
