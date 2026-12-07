"use client";

import { ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { markLossesCheckedAction } from "@/app/(app)/today/actions";
import { useBusy } from "@/components/flow/use-busy";
import { EmptyState } from "@/components/empty-state";
import { FlowDone, FlowShell, type FlowError, type FlowStep } from "@/components/flow/flow-shell";
import { buttonVariants } from "@/components/ui/button";
import { amountTone } from "@/components/amount-tone";
import type { TopLoss } from "@/lib/today";
import { formatMoney } from "@/lib/units";
import { cn } from "@/lib/utils";

const STEPS: FlowStep[] = [{ name: "biggest_losses", title: "The biggest losses", hint: "These ingredients lost the most money in the last count." }];

/** Check losses: the top three losses of the last approved count (the manager's job on Today). */
export function LossesFlow({ sessionId, countDate, losses }: { sessionId: string | null; countDate: string | null; losses: TopLoss[] }) {
  const pathname = usePathname();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<FlowError | null>(null);
  const [busy, run] = useBusy();
  const pending = busy !== null;

  // Earlier screens stay mounted: once finished and left, start fresh for the next visit.
  if (done && pathname !== "/today/losses") {
    setDone(false);
    setError(null);
  }

  if (done) {
    return <FlowDone summary={losses.length > 0 ? "Losses checked. Today is ticked off." : "Nothing was lost. Today is ticked off."} />;
  }

  function finish() {
    setError(null);
    run("Saving…", async () => {
      try {
        const result = await markLossesCheckedAction();
        if (result.ok) setDone(true);
        else setError({ code: "refused", message: result.message ?? "Could not save. Try again.", alreadyTracked: false });
      } catch {
        setError({ code: "network", message: "Could not reach the server. Try again." });
      }
    });
  }

  return (
    <FlowShell
      task="find_top_loss"
      title="Check losses"
      steps={STEPS}
      step={0}
      onNext={finish}
      nextLabel="Done checking"
      pending={pending}
      hideNext={sessionId === null}
      error={error}
    >
      {sessionId === null ? (
        <EmptyState icon={ClipboardCheck} title="No approved count yet" description="Losses are worked out from a count. Count your stock first and have it approved.">
          <Link href="/today/count" className={buttonVariants({ size: "lg" })}>
            Count stock
          </Link>
        </EmptyState>
      ) : (
        <>
          {countDate ? <p className="text-sm text-muted-foreground">From the count of {countDate}.</p> : null}
          {losses.length === 0 ? (
            <EmptyState size="sm" title="No losses" description="Everything counted matched what the sales, deliveries and waste explain." />
          ) : (
            <ul className="flex flex-col gap-3">
              {losses.map((loss) => (
                <li key={loss.ingredientId} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="min-w-0 text-lg font-semibold tracking-tight text-foreground">{loss.ingredientName}</h2>
                    <p className={cn("shrink-0 text-lg tabular-nums", amountTone(loss.lostValue, { emphasis: true }))}>{formatMoney(loss.lostValue)}</p>
                  </div>
                  <p className="text-sm text-muted-foreground">{loss.explanation}</p>
                  <Link href={`/ingredients/${loss.ingredientId}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 w-full text-base")}>
                    See ingredient
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link
            href={`/unexplained-usage/${sessionId}`}
            className="inline-flex min-h-11 items-center self-start text-sm font-medium text-primary hover:text-primary-hover hover:underline hover:underline-offset-4"
          >
            Open full report
          </Link>
        </>
      )}
    </FlowShell>
  );
}
