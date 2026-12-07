import { UX_TASKS, type UxEvent, type UxTask, type Variant } from "@/lib/db/schema";

/**
 * The A/B results from raw events (stage 8, DECISIONS.md 105). Pure, so it is
 * tested without a database. Durations are milliseconds between two
 * timestamps: plain numbers are fine here (no quantities or money).
 */

export type StatEvent = {
  userId: string;
  variant: Variant;
  event: UxEvent;
  task: UxTask | null;
  createdAt: Date;
};

export type Attempt = {
  userId: string;
  variant: Variant;
  task: UxTask;
  startedAt: Date;
  /** completed: a task_completed ended it. abandoned: task_abandoned, a new start, or it never finished. */
  outcome: "completed" | "abandoned";
  /** task_completed minus the attempt's task_started (the latest start before it). */
  durationMs: number | null;
  errors: number;
};

/**
 * Splits each user's events per task into attempts. An attempt starts at a
 * task_started and ends at the first task_completed (completed) or
 * task_abandoned (abandoned) after it. A second task_started before either
 * ends the first attempt as abandoned. task_error events count towards the
 * open attempt. Completions with no open attempt (someone doing the work
 * outside a test task) are ignored.
 */
export function buildAttempts(events: StatEvent[]): Attempt[] {
  const sorted = [...events].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const open = new Map<string, Attempt>();
  const attempts: Attempt[] = [];
  const close = (key: string, outcome: Attempt["outcome"], at?: Date) => {
    const attempt = open.get(key);
    if (!attempt) return;
    attempt.outcome = outcome;
    if (outcome === "completed" && at) attempt.durationMs = at.getTime() - attempt.startedAt.getTime();
    attempts.push(attempt);
    open.delete(key);
  };

  for (const event of sorted) {
    if (!event.task) continue;
    const key = `${event.userId}|${event.task}`;
    switch (event.event) {
      case "task_started":
        close(key, "abandoned");
        open.set(key, {
          userId: event.userId,
          variant: event.variant,
          task: event.task,
          startedAt: event.createdAt,
          outcome: "abandoned",
          durationMs: null,
          errors: 0,
        });
        break;
      case "task_error": {
        const attempt = open.get(key);
        if (attempt) attempt.errors += 1;
        break;
      }
      case "task_completed":
        close(key, "completed", event.createdAt);
        break;
      case "task_abandoned":
        close(key, "abandoned");
        break;
      default:
        break;
    }
  }
  for (const key of [...open.keys()]) close(key, "abandoned");
  return attempts.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export type TaskStats = {
  task: UxTask;
  /** People who started the task at least once. */
  users: number;
  attempts: number;
  completed: number;
  /** completed / attempts, 0 to 1; null without attempts. */
  completionRate: number | null;
  medianMs: number | null;
  meanMs: number | null;
  /** task_error events per attempt. */
  errorsPerAttempt: number | null;
  /** Attempts not completed / attempts. */
  abandonRate: number | null;
};

export type VariantStats = {
  variant: Variant;
  /** People with any event in this variant. */
  users: number;
  tasks: TaskStats[];
  /** Average System Usability Scale score, 0 to 100; null without answers. */
  susAverage: number | null;
  susResponses: number;
};

/** Below this many people per variant the results page warns that no conclusion can be drawn. */
export const MIN_USERS_PER_VARIANT = 10;

export function taskStats(attempts: Attempt[], task: UxTask): TaskStats {
  const mine = attempts.filter((attempt) => attempt.task === task);
  const done = mine.filter((attempt) => attempt.outcome === "completed");
  const durations = done.map((attempt) => attempt.durationMs).filter((ms): ms is number => ms !== null);
  const errors = mine.reduce((sum, attempt) => sum + attempt.errors, 0);
  const rate = (part: number) => (mine.length ? part / mine.length : null);
  return {
    task,
    users: new Set(mine.map((attempt) => attempt.userId)).size,
    attempts: mine.length,
    completed: done.length,
    completionRate: rate(done.length),
    medianMs: median(durations),
    meanMs: mean(durations),
    errorsPerAttempt: rate(errors),
    abandonRate: rate(mine.length - done.length),
  };
}

/** Per variant: people, the four tasks, and the SUS average. */
export function variantStats(events: StatEvent[], sus: { variant: Variant; score: number }[]): VariantStats[] {
  const attempts = buildAttempts(events);
  return (["A", "B"] as const).map((variant) => {
    const scores = sus.filter((row) => row.variant === variant).map((row) => row.score);
    return {
      variant,
      users: new Set(events.filter((event) => event.variant === variant).map((event) => event.userId)).size,
      tasks: UX_TASKS.map((task) => taskStats(attempts.filter((attempt) => attempt.variant === variant), task)),
      susAverage: mean(scores),
      susResponses: scores.length,
    };
  });
}

/**
 * System Usability Scale score (Brooke, 1996): odd items score (answer - 1),
 * even items (5 - answer); the sum times 2.5 gives 0 to 100.
 */
export function susScore(answers: number[]): number {
  if (answers.length !== 10 || answers.some((answer) => !Number.isInteger(answer) || answer < 1 || answer > 5)) {
    throw new Error("SUS needs ten answers from 1 to 5.");
  }
  const sum = answers.reduce((total, answer, index) => total + (index % 2 === 0 ? answer - 1 : 5 - answer), 0);
  return sum * 2.5;
}
