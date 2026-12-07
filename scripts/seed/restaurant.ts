import { readFileSync } from "node:fs";
import path from "node:path";
import Decimal from "decimal.js";
import { and, eq, gt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { approveCount, saveCountEntries, startCount, submitCount } from "../../lib/counts";
import { runAsUser } from "../../lib/db/rls";
import * as schema from "../../lib/db/schema";
import { countSessions, ingredients, menuItems, packSizes, recipeLines, salesImports, stockMovements } from "../../lib/db/schema";
import { confirmImport, parseCsv, prepareImport, previewImport } from "../../lib/imports";
import { zonedTimeToUtc } from "../../lib/imports/time";
import { appendMovements, stockAt, stockOf, type NewMovement } from "../../lib/ledger";
import { costPerBaseUnit, toDbQty, toDbUnitCost } from "../../lib/units";
import { SEED_COLUMN_MAP, SEED_DAY, SEED_INGREDIENTS, SEED_MENU } from "./data";

type Db = PostgresJsDatabase<typeof schema>;

export type SeedRestaurantOptions = {
  locationId: string;
  timezone: string;
  ownerId: string;
  managerId: string;
  staffId: string;
  /** The closing count's client id: unique across all locations. */
  countClientId: string;
  /** Counted amounts that differ from what was expected, absolute (the demo's mozzarella 1,900 g). */
  counted?: Record<string, string>;
  /** Amounts missing at the closing count, below what was expected (A/B test restaurants). */
  missing?: Record<string, string>;
  log?: (line: string) => void;
};

/**
 * The pizzeria example in one location: ingredients and pack sizes, the menu
 * with recipes, opening stock and the mozzarella delivery, the sample day's
 * sales, the dropped tray and the closing count (submitted by staff, approved
 * by the manager). Safe to run again: it updates the same rows and skips the
 * ledger parts that are already there. Used by the demo restaurant and by the
 * A/B test participants' restaurants (DECISIONS.md 106).
 */
export async function seedRestaurant(db: Db, options: SeedRestaurantOptions): Promise<void> {
  const { locationId, timezone, ownerId, managerId, staffId } = options;
  const log = options.log ?? (() => {});

  // Ingredients and pack sizes
  const ingredientIdByName = new Map<string, string>();
  for (const item of SEED_INGREDIENTS) {
    const columns = {
      baseUnit: item.baseUnit,
      costPerBaseUnit: toDbUnitCost(costPerBaseUnit(item.cost.price, item.cost.per)),
      reorderPoint: item.reorderPoint ? toDbQty(item.reorderPoint) : null,
      parLevel: item.parLevel ? toDbQty(item.parLevel) : null,
      category: item.category,
      storageArea: item.storageArea,
      isActive: true,
    };
    // Names are unique per location without regard to case, so match the same way.
    const [existing] = await db
      .select({ id: ingredients.id })
      .from(ingredients)
      .where(sql`${ingredients.locationId} = ${locationId} and lower(${ingredients.name}) = lower(${item.name})`);
    const [saved] = existing
      ? await db.update(ingredients).set(columns).where(sql`${ingredients.id} = ${existing.id}`).returning({ id: ingredients.id })
      : await db
          .insert(ingredients)
          .values({ locationId, name: item.name, ...columns })
          .returning({ id: ingredients.id });

    ingredientIdByName.set(item.name, saved.id);

    // Clear the default first, so the one-default-per-ingredient index never trips.
    await db.execute(sql`update public.pack_sizes set is_default = false where ingredient_id = ${saved.id} and is_default`);
    for (const [index, pack] of item.packs.entries()) {
      const packColumns = { qtyInBaseUnit: toDbQty(pack.qtyInBaseUnit), isDefault: index === 0 };
      await db
        .insert(packSizes)
        .values({ locationId, ingredientId: saved.id, label: pack.label, ...packColumns })
        .onConflictDoUpdate({ target: [packSizes.ingredientId, packSizes.label], set: packColumns });
    }
  }
  log(`Ingredients: ${SEED_INGREDIENTS.length}, with their pack sizes`);

  // Menu items and their recipes. Lines are confirmed, so the items are mapped.
  for (const item of SEED_MENU) {
    const recipe = Object.entries(item.recipe ?? {});
    const columns = {
      displayName: item.displayName ?? item.posName,
      kind: item.kind ?? ("item" as const),
      category: item.category,
      price: item.price ?? null,
      isMapped: recipe.length > 0,
      isIgnored: item.ignored ?? false,
    };
    const [existing] = await db
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(
        sql`${menuItems.locationId} = ${locationId} and ${menuItems.posItemId} is null and lower(${menuItems.posName}) = lower(${item.posName})`,
      );
    const [saved] = existing
      ? await db.update(menuItems).set(columns).where(sql`${menuItems.id} = ${existing.id}`).returning({ id: menuItems.id })
      : await db
          .insert(menuItems)
          .values({ locationId, posName: item.posName, ...columns })
          .returning({ id: menuItems.id });

    await db.delete(recipeLines).where(sql`${recipeLines.menuItemId} = ${saved.id}`);
    for (const [ingredientName, qtyBaseUnit] of recipe) {
      const ingredientId = ingredientIdByName.get(ingredientName);
      if (!ingredientId) throw new Error(`Recipe of ${item.posName}: unknown ingredient "${ingredientName}"`);
      await db.insert(recipeLines).values({
        locationId,
        menuItemId: saved.id,
        ingredientId,
        qtyBaseUnit: toDbQty(qtyBaseUnit),
        source: "manual",
        confirmedAt: new Date(),
        confirmedBy: ownerId,
      });
    }
  }
  log(`Menu: ${SEED_MENU.length} items, each with a recipe or ignored`);

  // Stock for the worked example's day. All movements go through lib/ledger.
  const at = (hour: number) => zonedTimeToUtc({ ...SEED_DAY.date, hour, minute: 0, second: 0 }, timezone);
  const [anyMovement] = await db
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(sql`${stockMovements.locationId} = ${locationId}`)
    .limit(1);
  if (anyMovement) {
    log("Stock: this restaurant already has movements, so opening stock was not added again");
  } else {
    const movements: NewMovement[] = [];
    for (const item of SEED_INGREDIENTS) {
      const ingredientId = ingredientIdByName.get(item.name)!;
      const isMozzarella = item.name === SEED_DAY.mozzarella.name;
      const opening = isMozzarella ? SEED_DAY.mozzarella.openingQty : item.parLevel;
      if (opening) {
        movements.push({
          ingredientId,
          qtyDelta: opening,
          type: "count_adjust",
          note: "Opening stock (seed)",
          occurredAt: at(SEED_DAY.openingHour),
          createdBy: ownerId,
        });
      }
      if (isMozzarella) {
        movements.push({
          ingredientId,
          qtyDelta: SEED_DAY.mozzarella.deliveryQty,
          type: "delivery",
          note: "5 × Bag 1 kg (seed)",
          occurredAt: at(SEED_DAY.deliveryHour),
          createdBy: ownerId,
        });
      }
    }
    await db.transaction((tx) => appendMovements(tx, locationId, movements));
    log(`Stock: opening stock for ${SEED_INGREDIENTS.length} ingredients and the mozzarella delivery`);
  }

  // The day's sales, through the same import code as the screen.
  const csv = parseCsv(readFileSync(path.resolve(SEED_DAY.salesFile), "utf8"));
  const prepared = prepareImport(csv, { ...SEED_COLUMN_MAP }, timezone);
  if (prepared.invalidRows.length > 0) throw new Error(`The sample sales file has ${prepared.invalidRows.length} invalid rows`);
  const imported = await db.transaction(async (tx) => {
    const preview = await previewImport(tx, locationId, prepared);
    if (preview.orders.new === 0) return null;
    return confirmImport(tx, locationId, ownerId, { fileName: path.basename(SEED_DAY.salesFile), prepared });
  });
  log(
    imported
      ? `Sales: ${imported.ordersImported} orders imported (${imported.linesImported} lines, ${imported.linesWaiting} waiting for a recipe)`
      : "Sales: the sample day was already imported",
  );
  // The import belongs to the sample day, not to the moment the seed ran:
  // otherwise Version B's Today would tick "Import yesterday's sales" for a
  // restaurant seeded today, such as a new A/B test participant's.
  const importedAt = at(SEED_DAY.importHour);
  await db
    .update(salesImports)
    .set({ createdAt: importedAt, confirmedAt: importedAt })
    .where(
      and(
        eq(salesImports.locationId, locationId),
        eq(salesImports.fileName, path.basename(SEED_DAY.salesFile)),
        eq(salesImports.status, "confirmed"),
        gt(salesImports.confirmedAt, importedAt),
      ),
    );

  // The dropped tray and the closing count. Done as the users, through the
  // same code as the screens, so RLS and the ledger rules apply.
  const mozzarellaId = ingredientIdByName.get(SEED_DAY.mozzarella.name)!;
  const minuteAt = (hour: number, minute: number) => zonedTimeToUtc({ ...SEED_DAY.date, hour, minute, second: 0 }, timezone);

  const [existingCount] = await db
    .select({ id: countSessions.id })
    .from(countSessions)
    .where(sql`${countSessions.clientId} = ${options.countClientId}`);
  if (existingCount) {
    log("Count: the closing count is already there");
    return;
  }
  await runAsUser(db, staffId, (tx) =>
    appendMovements(tx, locationId, [
      {
        ingredientId: mozzarellaId,
        qtyDelta: SEED_DAY.waste.qty,
        type: "waste",
        wasteReason: SEED_DAY.waste.reason,
        note: SEED_DAY.waste.note,
        occurredAt: minuteAt(SEED_DAY.waste.hour, SEED_DAY.waste.minute),
        createdBy: staffId,
      },
    ]),
  );

  const countTime = at(SEED_DAY.closingCount.hour);
  const sessionId = await runAsUser(db, staffId, async (tx) => {
    const expected = await stockAt(tx, locationId, countTime);
    const id = await startCount(tx, locationId, staffId, options.countClientId);
    await saveCountEntries(
      tx,
      locationId,
      staffId,
      id,
      SEED_INGREDIENTS.map((item) => {
        const ingredientId = ingredientIdByName.get(item.name)!;
        let counted = options.counted?.[item.name] ?? stockOf(expected, ingredientId);
        const missing = options.missing?.[item.name];
        if (missing) counted = new Decimal(stockOf(expected, ingredientId)).minus(missing).toFixed(3);
        // A shelf never holds less than nothing.
        return { ingredientId, amount: counted.startsWith("-") ? "0" : counted, unit: item.baseUnit };
      }),
    );
    await submitCount(tx, locationId, staffId, id, countTime);
    return id;
  });
  await runAsUser(db, managerId, (tx) => approveCount(tx, locationId, managerId, sessionId));
  log("Count: dropped tray logged; closing count submitted and approved");
}
