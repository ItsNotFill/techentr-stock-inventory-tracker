import type { UxTask } from "@/lib/db/schema";

export const TASK_LABELS: Record<UxTask, string> = {
  import_sales: "Import sales",
  log_delivery: "Log delivery",
  count_stock: "Count stock",
  find_top_loss: "Find the biggest loss",
};

/** "1 min 24 s", "45 s", or "—" without a value. Input in milliseconds. */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`;
}

/** 0.8333 -> "83%"; "—" without a value. */
export function formatPercent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

/** Errors per attempt with two decimals. */
export function formatRate(value: number | null): string {
  return value === null ? "—" : value.toFixed(2);
}
