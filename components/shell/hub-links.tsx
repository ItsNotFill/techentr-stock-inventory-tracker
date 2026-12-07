import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";

export type HubLink = { href: string; title: string; description: string; icon: LucideIcon };

/** Big tappable link cards for a hub page (Version B's Reports and Setup). */
export function HubLinks({ links }: { links: HubLink[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {links.map(({ href, title, description, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            className="flex min-h-16 cursor-pointer items-center gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{title}</span>
              <span className="text-sm text-muted-foreground">{description}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
