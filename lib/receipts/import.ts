import "server-only";
import Decimal from "decimal.js";
import { and, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db/rls";
import { menuItems, sales } from "@/lib/db/schema";
import { ImportError, type PreparedImport } from "@/lib/imports";
import { localDateOf, zonedTimeToUtc } from "@/lib/imports/time";
import type { ReceiptImportInput } from "@/lib/validation/receipts";
import { normalizeName } from "./match";

/**
 * An end-of-day report read from a photo becomes one sale, `eod:<date>`,
 * with one line per menu item, imported through the same code as a CSV
 * (lib/imports confirmImport): unknown items become menu items that need a
 * recipe, items with a recipe use stock, and the import can be undone. The
 * unique order id makes a second import of the same day impossible
 * (SCHEMA.md, sales; DECISIONS.md 110).
 */

/** The app accepts sales days at most this far back, like deliveries and waste. */
export const MAX_RECEIPT_DAYS_BACK = 31;
/** A report covers the whole day; its sales are dated in the evening, before a closing count. */
const SOLD_AT_HOUR = 22;

export const eodOrderId = (businessDate: string) => `eod:${businessDate}`;

function dayBounds(businessDate: string, timeZone: string) {
  const [year, month, day] = businessDate.split("-").map(Number);
  const start = zonedTimeToUtc({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const end = zonedTimeToUtc(
    { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: 0, minute: 0, second: 0 },
    timeZone,
  );
  return { start, end, year, month, day };
}

/** Why a business date cannot be imported, or null. */
export function businessDateProblem(businessDate: string, timeZone: string, now = new Date()): string | null {
  const [year, month, day] = businessDate.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return "That is not a real date.";
  const today = localDateOf(now, timeZone);
  if (businessDate > today) return "The report cannot be for a day in the future.";
  const [ty, tm, td] = today.split("-").map(Number);
  const daysBack = (Date.UTC(ty, tm - 1, td) - check.getTime()) / 86_400_000;
  if (daysBack > MAX_RECEIPT_DAYS_BACK) return `The report can be at most ${MAX_RECEIPT_DAYS_BACK} days old.`;
  return null;
}

export type ReceiptDateStatus = {
  /** A report for this day was already imported (undo it in the import history first). */
  alreadyImported: boolean;
  /** Orders from a CSV import on this day: importing the report too would count them twice. */
  ordersThatDay: number;
};

export async function receiptDateStatus(tx: Tx, locationId: string, timeZone: string, businessDate: string): Promise<ReceiptDateStatus> {
  const { start, end } = dayBounds(businessDate, timeZone);
  const [eod] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(eq(sales.locationId, locationId), eq(sales.posOrderId, eodOrderId(businessDate))));
  const [others] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(sales)
    .where(
      and(
        eq(sales.locationId, locationId),
        gte(sales.soldAt, start),
        lt(sales.soldAt, end),
        ne(sales.posOrderId, eodOrderId(businessDate)),
      ),
    );
  return { alreadyImported: Boolean(eod), ordersThatDay: others?.count ?? 0 };
}

/**
 * The checked lines as an import of one order. Lines for the same menu item
 * (or, without one, the same name) are added up; a cancelled line takes its
 * quantity back off. What is left at zero or below is not imported.
 */
export async function prepareReceiptImport(
  tx: Tx,
  locationId: string,
  timeZone: string,
  input: ReceiptImportInput,
): Promise<PreparedImport> {
  const problem = businessDateProblem(input.businessDate, timeZone);
  if (problem) throw new ImportError(problem);

  const ids = [...new Set(input.lines.flatMap((line) => (line.menuItemId ? [line.menuItemId] : [])))];
  const chosen = ids.length
    ? await tx
        .select({ id: menuItems.id, posName: menuItems.posName, posItemId: menuItems.posItemId })
        .from(menuItems)
        .where(and(eq(menuItems.locationId, locationId), inArray(menuItems.id, ids)))
    : [];
  const byId = new Map(chosen.map((item) => [item.id, item]));

  const totals = new Map<string, { itemName: string; itemId: string | null; qty: Decimal }>();
  for (const line of input.lines) {
    let key: string;
    let itemName: string;
    let itemId: string | null = null;
    if (line.menuItemId) {
      const item = byId.get(line.menuItemId);
      if (!item) throw new ImportError("A menu item on this report no longer exists. Choose it again.");
      key = `id:${item.id}`;
      itemName = item.posName;
      itemId = item.posItemId;
    } else {
      key = `name:${normalizeName(line.name)}`;
      itemName = line.name.trim();
    }
    const total = totals.get(key) ?? { itemName, itemId, qty: new Decimal(0) };
    total.qty = total.qty.plus(line.qty);
    totals.set(key, total);
  }

  const { year, month, day } = dayBounds(input.businessDate, timeZone);
  const soldAt = zonedTimeToUtc({ year, month, day, hour: SOLD_AT_HOUR, minute: 0, second: 0 }, timeZone);
  const orderId = eodOrderId(input.businessDate);
  const rows = [...totals.values()]
    .filter((total) => total.qty.gt(0))
    .map((total, index) => ({
      rowNumber: index + 1,
      orderId,
      itemName: total.itemName,
      itemId: total.itemId,
      qty: total.qty.toFixed(0),
      soldAt,
    }));
  if (rows.length === 0) throw new ImportError("There is nothing to import: no item has a quantity above zero.");

  return { totalRows: rows.length, orders: [{ posOrderId: orderId, soldAt, lines: rows }], invalidRows: [], blockedOrderIds: [] };
}
