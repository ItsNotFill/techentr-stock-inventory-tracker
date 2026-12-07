"use client";

import { BarChart3 } from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { weekLabel } from "@/lib/dashboard/owner-charts-math";
import type { OwnerCharts } from "@/lib/dashboard/owner-charts";
import { WASTE_REASONS } from "@/lib/dashboard/owner-charts";
import { formatMoney } from "@/lib/units";

type Links = { import: string; delivery: string; count: string; waste: string };

/** Where the empty states send the owner: Version B keeps its jobs under /today. */
const LINKS: Record<"A" | "B", Links> = {
  A: {
    import: "/import",
    delivery: "/deliveries",
    count: "/count",
    waste: "/waste",
  },
  B: {
    import: "/today/import",
    delivery: "/today/delivery",
    count: "/today/count",
    waste: "/waste",
  },
} as const;

const REASON_LABELS = {
  expired: "Expired",
  dropped: "Dropped",
  burnt: "Burnt",
  other: "Other",
} as const;
const REASON_COLORS = {
  expired: "var(--chart-1)",
  dropped: "var(--chart-3)",
  burnt: "var(--chart-4)",
  other: "var(--chart-5)",
} as const;

const CHART_HEIGHT = 240;
const AXIS_TICK = { fill: "var(--muted-foreground)", fontSize: 12 };

/** Recharts draws numbers: these only set bar lengths. Every printed figure comes from the strings. */
const draw = (value: string) => Number(value);
const euroTick = (value: number) => `€${Math.round(value)}`;

function ChartCard({
  title,
  description,
  summary,
  children,
}: {
  title: string;
  description: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="sr-only">{summary}</p>
        {children}
      </CardContent>
    </Card>
  );
}

function Empty({ title, description, href, action }: { title: string; description: string; href: string; action: string }) {
  return (
    <EmptyState size="sm" title={title} description={description}>
      <Button asChild variant="outline">
        <Link href={href}>{action}</Link>
      </Button>
    </EmptyState>
  );
}

/** The same figures as the picture, for screen readers. */
function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, index) =>
                index === 0 ? (
                  <th key={index} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={index}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type TooltipEntry = {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
};

function MoneyTooltip({
  active,
  payload,
  label,
  percent,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: string | number;
  percent?: Record<string, string | null>;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-md">
      <p className="font-medium">{label}</p>
      {payload.map((entry) => (
        <p key={String(entry.dataKey)} className="tabular-nums" style={{ color: entry.color }}>
          {entry.name}: {entry.dataKey === "percent" ? `${percent?.[String(label)] ?? "-"}%` : formatMoney(String(entry.value ?? 0))}
        </p>
      ))}
    </div>
  );
}

function SalesChart({ data, links }: { data: OwnerCharts; links: Links }) {
  const rows = data.salesAndCost.map((week) => ({
    label: weekLabel(week.weekStart),
    sales: draw(week.sales),
    percent: week.foodCostPercent === null ? null : draw(week.foodCostPercent),
  }));
  const percentByLabel = Object.fromEntries(data.salesAndCost.map((week) => [weekLabel(week.weekStart), week.foodCostPercent]));
  const last = [...data.salesAndCost].reverse().find((week) => draw(week.sales) > 0);
  const summary = last
    ? `Sales and food cost per week, last 8 weeks. Latest week with sales, from ${weekLabel(last.weekStart)}: ${formatMoney(last.sales)}, food cost ${last.foodCostPercent ?? "unknown"}% of sales.`
    : "No sales in the last 8 weeks.";
  return (
    <ChartCard title="Sales and food cost" description="Sales per week in euros, and how much of it went on ingredients." summary={summary}>
      {data.hasSales ? (
        <>
          <div role="img" aria-label={summary} style={{ height: CHART_HEIGHT }}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: CHART_HEIGHT }}>
              <ComposedChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={AXIS_TICK} stroke="var(--border)" interval="preserveStartEnd" />
                <YAxis yAxisId="money" allowDecimals={false} tickFormatter={euroTick} tick={AXIS_TICK} stroke="var(--border)" width={52} />
                <YAxis
                  yAxisId="percent"
                  orientation="right"
                  tickFormatter={(value: number) => `${value}%`}
                  tick={AXIS_TICK}
                  stroke="var(--border)"
                  width={40}
                />
                <Tooltip content={<MoneyTooltip percent={percentByLabel} />} cursor={{ fill: "var(--row-hover)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="money" dataKey="sales" name="Sales" fill="var(--chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line
                  yAxisId="percent"
                  dataKey="percent"
                  name="Food cost %"
                  stroke="var(--chart-3)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "var(--chart-3)" }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Sales and food cost per week"
            head={["Week from", "Sales", "Food cost", "Food cost % of sales"]}
            rows={data.salesAndCost.map((week) => [
              weekLabel(week.weekStart),
              formatMoney(week.sales),
              formatMoney(week.foodCost),
              week.foodCostPercent ? `${week.foodCostPercent}%` : "none",
            ])}
          />
        </>
      ) : (
        <Empty
          title="No sales imported yet"
          description="Import your sales to see what you sell and what it costs."
          href={links.import}
          action="Import sales"
        />
      )}
    </ChartCard>
  );
}

function UnexplainedChart({ data, links }: { data: OwnerCharts; links: Links }) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  });
  const rows = data.unexplained.map((count) => ({
    label: fmt.format(count.date),
    lost: draw(count.lost),
  }));
  const summary = rows.length
    ? `Unexplained usage per approved count, in euros lost. ${data.unexplained.map((count, index) => `${rows[index].label}: ${formatMoney(count.lost)}`).join("; ")}.`
    : "No approved counts yet.";
  return (
    <ChartCard title="Unexplained usage per count" description="Euros lost in each approved count, oldest to newest." summary={summary}>
      {rows.length ? (
        <>
          <div role="img" aria-label={summary} style={{ height: CHART_HEIGHT }}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: CHART_HEIGHT }}>
              <BarChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={AXIS_TICK} stroke="var(--border)" />
                <YAxis allowDecimals={false} tickFormatter={euroTick} tick={AXIS_TICK} stroke="var(--border)" width={52} />
                <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--row-hover)" }} />
                <Bar dataKey="lost" name="Lost" fill="var(--destructive)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Euros lost per approved count"
            head={["Count", "Euros lost"]}
            rows={data.unexplained.map((count, index) => [
              `${rows[index].label} (${count.sessionId.slice(0, 8)})`,
              formatMoney(count.lost),
            ])}
          />
        </>
      ) : (
        <Empty
          title="No approved counts yet"
          description="Count your stock and approve it to see what went missing."
          href={links.count}
          action="Count stock"
        />
      )}
    </ChartCard>
  );
}

function WasteChart({ data, links }: { data: OwnerCharts; links: Links }) {
  const rows = data.waste.map((week) => ({
    label: weekLabel(week.weekStart),
    ...Object.fromEntries(WASTE_REASONS.map((reason) => [reason, draw(week.byReason[reason])])),
  }));
  const summary = data.hasWaste
    ? `Waste per week in euros by reason. ${data.waste.map((week) => `${weekLabel(week.weekStart)}: ${formatMoney(week.total)}`).join("; ")}.`
    : "No waste logged in the last 8 weeks.";
  return (
    <ChartCard title="Waste" description="Euros thrown away per week, by reason." summary={summary}>
      {data.hasWaste ? (
        <>
          <div role="img" aria-label={summary} style={{ height: CHART_HEIGHT }}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: CHART_HEIGHT }}>
              <BarChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={AXIS_TICK} stroke="var(--border)" interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tickFormatter={euroTick} tick={AXIS_TICK} stroke="var(--border)" width={52} />
                <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--row-hover)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {WASTE_REASONS.map((reason) => (
                  <Bar
                    key={reason}
                    dataKey={reason}
                    name={REASON_LABELS[reason]}
                    stackId="waste"
                    fill={REASON_COLORS[reason]}
                    stroke="var(--card)"
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Waste per week in euros by reason"
            head={["Week from", ...WASTE_REASONS.map((reason) => REASON_LABELS[reason]), "Total"]}
            rows={data.waste.map((week) => [
              weekLabel(week.weekStart),
              ...WASTE_REASONS.map((reason) => formatMoney(week.byReason[reason])),
              formatMoney(week.total),
            ])}
          />
        </>
      ) : (
        <Empty
          title="No waste logged"
          description="Log what is thrown away to see where the money goes."
          href={links.waste}
          action="Log waste"
        />
      )}
    </ChartCard>
  );
}

function PurchasesChart({ data, links }: { data: OwnerCharts; links: Links }) {
  const rows = data.purchases.map((week) => ({
    label: weekLabel(week.weekStart),
    purchases: draw(week.purchases),
    usage: draw(week.usage),
  }));
  const summary = data.hasPurchases
    ? `Purchases against usage per week in euros. ${data.purchases.map((week) => `${weekLabel(week.weekStart)}: bought ${formatMoney(week.purchases)}, used ${formatMoney(week.usage)}`).join("; ")}.`
    : "No deliveries or sales in the last 8 weeks.";
  return (
    <ChartCard
      title="Purchases against usage"
      description="What you bought each week next to the ingredients your sales used."
      summary={summary}
    >
      {data.hasPurchases ? (
        <>
          <div role="img" aria-label={summary} style={{ height: CHART_HEIGHT }}>
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: CHART_HEIGHT }}>
              <BarChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={AXIS_TICK} stroke="var(--border)" interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tickFormatter={euroTick} tick={AXIS_TICK} stroke="var(--border)" width={52} />
                <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--row-hover)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="purchases" name="Bought" fill="var(--chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="usage" name="Used" fill="var(--chart-4)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DataTable
            caption="Purchases and usage per week in euros"
            head={["Week from", "Bought", "Used"]}
            rows={data.purchases.map((week) => [weekLabel(week.weekStart), formatMoney(week.purchases), formatMoney(week.usage)])}
          />
        </>
      ) : (
        <Empty
          title="No deliveries logged yet"
          description="Log deliveries to compare what you buy with what you use."
          href={links.delivery}
          action="Log delivery"
        />
      )}
    </ChartCard>
  );
}

/** "How the kitchen is doing": four charts for the owner, last 8 weeks. */
export function OwnerChartsSection({ data, version }: { data: OwnerCharts; version: "A" | "B" }) {
  const links = LINKS[version];
  return (
    <section className="flex flex-col gap-3" aria-labelledby="owner-charts-title">
      <div className="flex items-center gap-2">
        <BarChart3 className="size-5 text-primary" aria-hidden />
        <h2 id="owner-charts-title" className="text-lg font-semibold tracking-tight">
          How the kitchen is doing
        </h2>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SalesChart data={data} links={links} />
        <UnexplainedChart data={data} links={links} />
        <WasteChart data={data} links={links} />
        <PurchasesChart data={data} links={links} />
      </div>
    </section>
  );
}
