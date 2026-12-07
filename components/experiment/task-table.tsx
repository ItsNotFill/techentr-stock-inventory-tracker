import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { VariantStats } from "@/lib/tracking/stats";
import { TASK_LABELS, formatDuration, formatPercent, formatRate } from "./format";

const COLUMNS = [
  { key: "completion", label: "Completed", get: (t: VariantStats["tasks"][number]) => formatPercent(t.completionRate) },
  { key: "median", label: "Median time", get: (t: VariantStats["tasks"][number]) => formatDuration(t.medianMs) },
  { key: "mean", label: "Mean time", get: (t: VariantStats["tasks"][number]) => formatDuration(t.meanMs) },
  { key: "errors", label: "Errors per attempt", get: (t: VariantStats["tasks"][number]) => formatRate(t.errorsPerAttempt) },
  { key: "abandon", label: "Abandoned", get: (t: VariantStats["tasks"][number]) => formatPercent(t.abandonRate) },
  { key: "attempts", label: "Attempts", get: (t: VariantStats["tasks"][number]) => String(t.attempts) },
] as const;

/** One table from `md` up (a column group per version); on a phone one card per task. */
export function TaskTable({ stats }: { stats: VariantStats[] }) {
  const a = stats.find((s) => s.variant === "A")!;
  const b = stats.find((s) => s.variant === "B")!;
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Task</TableHead>
              <TableHead>Version</TableHead>
              {COLUMNS.map((column) => (
                <TableHead key={column.key} className="text-right">
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {a.tasks.flatMap((task, index) =>
              ([["A", task], ["B", b.tasks[index]]] as const).map(([variant, row]) => (
                <TableRow key={`${task.task}-${variant}`}>
                  {variant === "A" ? (
                    <TableCell rowSpan={2} className="align-top font-medium">
                      {TASK_LABELS[task.task]}
                    </TableCell>
                  ) : null}
                  <TableCell>Version {variant}</TableCell>
                  {COLUMNS.map((column) => (
                    <TableCell key={column.key} className="text-right tabular-nums">
                      {column.get(row)}
                    </TableCell>
                  ))}
                </TableRow>
              )),
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-3 md:hidden">
        {a.tasks.map((task, index) => (
          <section key={task.task} className="rounded-lg border border-border bg-card p-3 shadow-sm" aria-label={TASK_LABELS[task.task]}>
            <h3 className="mb-2 text-base font-semibold">{TASK_LABELS[task.task]}</h3>
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="py-1 text-left font-medium">
                    <span className="sr-only">Measure</span>
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">Version A</th>
                  <th scope="col" className="py-1 text-right font-medium">Version B</th>
                </tr>
              </thead>
              <tbody>
                {COLUMNS.map((column) => (
                  <tr key={column.key} className="border-t border-border">
                    <th scope="row" className="py-1.5 pr-2 text-left font-normal text-muted-foreground">
                      {column.label}
                    </th>
                    <td className="py-1.5 text-right">{column.get(task)}</td>
                    <td className="py-1.5 text-right">{column.get(b.tasks[index])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </>
  );
}
