"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { VariantStats } from "@/lib/tracking/stats";
import { TASK_LABELS, formatDuration } from "./format";

type Row = { task: string; A: number | null; B: number | null };

/** Median time per task, Version A against Version B, in seconds (a plain number only sets the bar length). */
export function MedianChart({ stats }: { stats: VariantStats[] }) {
  const a = stats.find((s) => s.variant === "A");
  const b = stats.find((s) => s.variant === "B");
  const rows: Row[] = (a?.tasks ?? []).map((task, index) => ({
    task: TASK_LABELS[task.task],
    A: task.medianMs === null ? null : Math.round(task.medianMs / 1000),
    B: b?.tasks[index]?.medianMs == null ? null : Math.round(b.tasks[index].medianMs / 1000),
  }));
  const summary = rows
    .map((row) => `${row.task}: A ${formatDuration(row.A === null ? null : row.A * 1000)}, B ${formatDuration(row.B === null ? null : row.B * 1000)}`)
    .join("; ");

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5" aria-labelledby="median-chart-title">
      <h2 id="median-chart-title" className="text-base font-semibold">
        Median time per task
      </h2>
      <div role="img" aria-label={`Bar chart of median time in seconds per task. ${summary}`} className="h-[28rem]">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 448 }}>
          <BarChart data={rows} layout="vertical" margin={{ top: 8, right: 16, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis type="number" tickFormatter={(value: number) => `${value} s`} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} stroke="var(--border)" allowDecimals={false} />
            <YAxis type="category" dataKey="task" width={96} tick={{ fill: "var(--foreground)", fontSize: 12 }} stroke="var(--border)" interval={0} />
            <Tooltip
              formatter={(value) => formatDuration(typeof value === "number" ? value * 1000 : null)}
              cursor={{ fill: "var(--row-hover)" }}
              contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }}
            />
            <Legend wrapperStyle={{ fontSize: 13, color: "var(--foreground)" }} />
            <Bar dataKey="A" name="Version A" fill="var(--chart-4)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
            <Bar dataKey="B" name="Version B" fill="var(--chart-1)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
