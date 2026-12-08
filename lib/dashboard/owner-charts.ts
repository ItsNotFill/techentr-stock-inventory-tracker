import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/db/rls";
import type { WasteReason } from "@/lib/db/schema";
import { toDbMoney, toDecimal } from "@/lib/units";
import { listApprovedCounts } from "@/lib/variance";
import { CHART_WEEKS, percentOf, weekStarts } from "./owner-charts-math";

/**
 * The four owner charts on the landing page (SPEC.md, "How the kitchen is
 * doing"), in one read: the last eight weeks (Monday to Sunday in the
 * location's timezone) and the last eight approved counts. Money is summed in
 * the database as numeric and travels as strings; the chart component turns
 * it into numbers only to draw.
 *
 * Ingredient cost is quantity x the ingredient's current cost_per_base_unit,
 * not the cost at the time of the movement: a price change moves old weeks
 * too. That is close enough for a trend (DECISIONS.md).
 */

export const WASTE_REASONS = ["expired", "dropped", "burnt", "other"] as const satisfies readonly WasteReason[];

export type SalesWeek = {
  weekStart: string;
  /** Euros: quantity x menu price, items without a price left out. */
  sales: string;
  /** Euros: ingredient cost of what was sold. */
  foodCost: string;
  /** Food cost as a percentage of sales, one decimal; null when there were no sales. */
  foodCostPercent: string | null;
};
export type UnexplainedCount = { sessionId: string; date: Date; lost: string };
export type WasteWeek = {
  weekStart: string;
  total: string;
  byReason: Record<WasteReason, string>;
};
export type PurchaseWeek = {
  weekStart: string;
  purchases: string;
  usage: string;
};

export type OwnerCharts = {
  weeks: string[];
  salesAndCost: SalesWeek[];
  /** Oldest first. */
  unexplained: UnexplainedCount[];
  waste: WasteWeek[];
  purchases: PurchaseWeek[];
  hasSales: boolean;
  hasWaste: boolean;
  hasPurchases: boolean;
};

type WeekRow = { week: string; reason?: WasteReason | null; amount: string };

/** Week start as local text: the Monday of the week the moment falls in, in the location's timezone. */
const weekOf = (column: ReturnType<typeof sql.raw>, timeZone: string) =>
  sql`to_char(date_trunc('week', ${column} at time zone ${timeZone}), 'YYYY-MM-DD')`;

function sumByWeek(rows: WeekRow[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of rows)
    map.set(
      row.week,
      toDecimal(map.get(row.week) ?? "0")
        .plus(toDecimal(row.amount))
        .toString(),
    );
  return map;
}

export async function getOwnerCharts(tx: Tx, locationId: string, timeZone: string, now = new Date()): Promise<OwnerCharts> {
  const weeks = weekStarts(now, timeZone, CHART_WEEKS);
  const since = sql`${weeks[0]}::date::timestamp at time zone ${timeZone}`;

  // Sales: quantity x menu price (a refund is a negative quantity).
  const salesRows = await tx.execute<WeekRow>(sql`
    select ${weekOf(sql.raw("s.sold_at"), timeZone)} as week, sum(sl.qty * mi.price)::text as amount
    from sale_lines sl
    join sales s on s.id = sl.sale_id and s.location_id = sl.location_id
    join menu_items mi on mi.id = sl.menu_item_id and mi.location_id = sl.location_id
    where sl.location_id = ${locationId} and mi.price is not null and s.sold_at >= ${since}
    group by 1`);

  // Ingredient cost of sales: the sale movements the ledger holds (sub-recipes already expanded).
  const costRows = await tx.execute<WeekRow>(sql`
    select ${weekOf(sql.raw("m.occurred_at"), timeZone)} as week, (-sum(m.qty_delta * i.cost_per_base_unit))::text as amount
    from stock_movements m
    join ingredients i on i.id = m.ingredient_id and i.location_id = m.location_id
    where m.location_id = ${locationId} and m.type = 'sale' and m.occurred_at >= ${since}
    group by 1`);

  const wasteRows = await tx.execute<WeekRow>(sql`
    select ${weekOf(sql.raw("m.occurred_at"), timeZone)} as week, m.waste_reason as reason, (-sum(m.qty_delta * i.cost_per_base_unit))::text as amount
    from stock_movements m
    join ingredients i on i.id = m.ingredient_id and i.location_id = m.location_id
    where m.location_id = ${locationId} and m.type = 'waste' and m.occurred_at >= ${since}
    group by 1, 2`);

  // Purchases: the invoice line total, else quantity x current cost.
  const purchaseRows = await tx.execute<WeekRow>(sql`
    select ${weekOf(sql.raw("d.delivered_at"), timeZone)} as week,
      sum(coalesce(dl.line_total, dl.qty_base_unit * i.cost_per_base_unit, 0))::text as amount
    from delivery_lines dl
    join deliveries d on d.id = dl.delivery_id and d.location_id = dl.location_id
    left join ingredients i on i.id = dl.ingredient_id and i.location_id = dl.location_id
    where dl.location_id = ${locationId} and d.status = 'confirmed' and d.delivered_at >= ${since}
    group by 1`);

  const sales = sumByWeek([...salesRows]);
  const cost = sumByWeek([...costRows]);
  const purchases = sumByWeek([...purchaseRows]);

  const wasteByWeek = new Map<string, Record<WasteReason, string>>();
  for (const row of wasteRows) {
    const entry = wasteByWeek.get(row.week) ?? {
      expired: "0",
      dropped: "0",
      burnt: "0",
      other: "0",
    };
    if (row.reason) entry[row.reason] = toDecimal(entry[row.reason]).plus(toDecimal(row.amount)).toString();
    wasteByWeek.set(row.week, entry);
  }

  const counts = await listApprovedCounts(tx, locationId, 8);

  const salesAndCost = weeks.map((weekStart) => {
    const weekSales = toDbMoney(sales.get(weekStart) ?? "0");
    const weekCost = toDbMoney(cost.get(weekStart) ?? "0");
    return {
      weekStart,
      sales: weekSales,
      foodCost: weekCost,
      foodCostPercent: percentOf(weekCost, weekSales),
    };
  });
  const waste = weeks.map((weekStart) => {
    const raw = wasteByWeek.get(weekStart) ?? {
      expired: "0",
      dropped: "0",
      burnt: "0",
      other: "0",
    };
    const byReason = Object.fromEntries(WASTE_REASONS.map((reason) => [reason, toDbMoney(raw[reason])])) as Record<WasteReason, string>;
    const total = toDbMoney(WASTE_REASONS.reduce((sum, reason) => sum.plus(toDecimal(raw[reason])), toDecimal("0")));
    return { weekStart, total, byReason };
  });
  const purchaseWeeks = weeks.map((weekStart) => ({
    weekStart,
    purchases: toDbMoney(purchases.get(weekStart) ?? "0"),
    usage: toDbMoney(cost.get(weekStart) ?? "0"),
  }));

  return {
    weeks,
    salesAndCost,
    // The list is newest first; the chart reads left to right, oldest first. Lost is shown as a positive amount of euros.
    unexplained: counts
      .map((count) => ({
        sessionId: count.sessionId,
        // The count time, as the counts list shows it: approval can come days later.
        date: count.submittedAt,
        lost: toDbMoney(toDecimal(count.lostValue).abs()),
      }))
      .reverse(),
    waste,
    purchases: purchaseWeeks,
    hasSales: salesAndCost.some((week) => toDecimal(week.sales).gt(0)),
    hasWaste: waste.some((week) => toDecimal(week.total).gt(0)),
    hasPurchases: purchaseWeeks.some((week) => toDecimal(week.purchases).gt(0) || toDecimal(week.usage).gt(0)),
  };
}
