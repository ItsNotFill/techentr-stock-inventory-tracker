import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One job of the Today checklist: icon, title, one plain line and its state.
 * Done shows a "Done" badge with the time and "Do again"; open shows Start,
 * filled green only on the highlighted (next) job. `extra` holds a card's
 * second action (for example "No delivery today").
 */
export function JobCard({
  icon: Icon,
  title,
  description,
  href,
  done,
  doneLabel = "Done",
  linkLabel,
  doneTime,
  highlighted,
  extra,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  href: string;
  done: boolean;
  doneLabel?: string;
  /** Replaces "Do again" on a done card. */
  linkLabel?: string;
  /** "09:42", shown as "at 09:42". */
  doneTime?: string;
  highlighted: boolean;
  extra?: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex flex-col gap-4 rounded-lg border bg-card p-4 shadow-sm",
        highlighted ? "border-2 border-primary" : "border-border",
      )}
    >
      <div className="flex items-start gap-3">
        <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", done ? "bg-success text-success-foreground" : "bg-accent text-primary")}>
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
            {done ? (
              <Badge variant="success">
                {doneLabel}
                {doneTime ? ` at ${doneTime}` : ""}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 [&>*]:min-h-12 [&>*]:flex-1">
        <Link
          href={href}
          className={cn(buttonVariants({ variant: highlighted && !done ? "default" : "outline", size: "lg" }), "h-12 text-base")}
        >
          {done ? (linkLabel ?? "Do again") : "Start"}
        </Link>
        {extra}
      </div>
    </li>
  );
}
