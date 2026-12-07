"use client";

import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef } from "react";
import { trackEvent } from "@/app/(app)/tracking-actions";
import { TrackOnMount } from "@/components/tracking/track";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UxTask } from "@/lib/db/schema/experiments";

/**
 * The frame of Version B's guided flows (stage 8, DECISIONS.md 105): a title,
 * "Step x of n", a progress bar, plain content, and a bottom bar with big Back
 * and Next buttons. Steps are data; the flow itself (what each step shows and
 * what Next does) belongs to the parent, which owns the step number.
 *
 * Tracking is built in: task_started on open, step_viewed on every step,
 * task_error when `error` changes, task_abandoned on Exit. The Done screen is
 * `FlowDone`; render it instead of the shell.
 */

export type FlowStep = {
  /** Short code for tracking ("ingredient", "amount"). */
  name: string;
  /** The question or instruction at the top of the step. */
  title: string;
  hint?: string;
};

export type FlowError = {
  /** Short code for tracking ("invalid_amount"). */
  code: string;
  message: string;
  /** Set when the server already recorded this error (a refused save). */
  alreadyTracked?: boolean;
};

export function FlowShell({
  task,
  title,
  steps,
  step,
  onBack,
  onNext,
  nextLabel = "Next",
  nextDisabled = false,
  pending = false,
  pendingLabel = "Saving…",
  hideNext = false,
  error,
  children,
}: {
  task: UxTask;
  /** The flow's name, shown small above the step ("Log delivery"). */
  title: string;
  steps: FlowStep[];
  /** Zero-based. */
  step: number;
  /** Defaults to leaving the flow (Exit) when not given. */
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  pending?: boolean;
  /** What the Next button says while working ("Checking…", "Importing…"). */
  pendingLabel?: string;
  hideNext?: boolean;
  /** A new object each time a step shows a message, so every message is counted. */
  error?: FlowError | null;
  children: React.ReactNode;
}) {
  const uid = useId();
  const router = useRouter();
  const pathname = usePathname();
  const current = steps[step];
  const percent = Math.round(((step + 1) / steps.length) * 100);

  // One step_viewed per step visit. Earlier screens stay mounted, so key it on the step.
  const viewed = useRef<number | null>(null);
  useEffect(() => {
    if (viewed.current === step) return;
    viewed.current = step;
    void trackEvent({ event: "step_viewed", task, screen: pathname, meta: { step: step + 1, step_name: current.name } });
  }, [step, task, pathname, current.name]);

  const reported = useRef<FlowError | null>(null);
  useEffect(() => {
    if (!error || reported.current === error) return;
    reported.current = error;
    if (error.alreadyTracked) return;
    void trackEvent({ event: "task_error", task, screen: pathname, meta: { code: error.code, step: step + 1 } });
  }, [error, task, pathname, step]);

  async function exit() {
    await trackEvent({ event: "task_abandoned", task, screen: pathname, meta: { step: step + 1, step_name: current.name } });
    router.push("/today");
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 pb-24">
      <TrackOnMount event="task_started" task={task} />
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={() => void exit()}>
          <X aria-hidden />
          Exit
        </Button>
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted-foreground" id={`${uid}-step`}>
          Step {step + 1} of {steps.length}
        </p>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
          aria-labelledby={`${uid}-step`}
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{current.title}</h1>
        {current.hint ? <p className="text-base text-muted-foreground">{current.hint}</p> : null}
      </div>

      {error ? (
        <Alert variant="destructive" aria-live="polite">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-4">{children}</div>

      {/* Above the phone tab bar; from md up at the bottom of the screen, within the content width. */}
      <div className="fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-30 border-t border-border bg-card md:bottom-0">
        <div className="mx-auto flex w-full max-w-2xl gap-3 p-3 md:px-8">
          <Button type="button" variant="outline" className="h-14 flex-1 text-base" onClick={onBack ?? (() => void exit())}>
            <ArrowLeft aria-hidden />
            Back
          </Button>
          {hideNext ? null : (
            <Button type="button" className="h-14 flex-[2] text-base" onClick={onNext} disabled={nextDisabled || pending}>
              {pending ? pendingLabel : nextLabel}
              {pending ? null : <ArrowRight aria-hidden />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The end of a flow: a big tick, one line on what happened, and the way back to Today. */
export function FlowDone({ summary }: { summary: string }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 py-10 text-center">
      <div className="flex size-24 items-center justify-center rounded-full bg-success text-success-foreground">
        <Check className="size-12" aria-hidden />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">All done</h1>
        <p className="text-base text-muted-foreground">{summary}</p>
      </div>
      <Link href="/today" className={cn(buttonVariants({ size: "lg" }), "h-14 w-full text-base")}>
        Back to Today
      </Link>
    </div>
  );
}
