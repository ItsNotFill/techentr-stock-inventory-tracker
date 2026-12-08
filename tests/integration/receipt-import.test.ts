import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsUser } from "@/lib/db/rls";
import { menuItems, saleLines, sales, salesImports } from "@/lib/db/schema";
import { confirmImport, ImportError, parseCsv, prepareImport, undoImport } from "@/lib/imports";
import { localDateOf } from "@/lib/imports/time";
import { createIngredient } from "@/lib/ingredients";
import { appendMovements, stockNow, stockOf } from "@/lib/ledger";
import { createMenuItem, saveRecipe } from "@/lib/menu";
import { businessDateProblem, eodOrderId, prepareReceiptImport, receiptDateStatus } from "@/lib/receipts/import";
import { ingredientFormSchema } from "@/lib/validation/ingredients";
import { menuItemFormSchema, recipeInputSchema } from "@/lib/validation/menu";
import type { ReceiptImportInput } from "@/lib/validation/receipts";
import {
  createTestDb,
  createTestRestaurant,
  createTestUser,
  deleteTestRestaurants,
  deleteTestUser,
  hasDatabase,
  type TestDb,
  type TestRestaurant,
  type TestUser,
} from "../helpers/db";

const TIMEZONE = "Europe/Amsterdam";

/** A local date `days` before today in the restaurant's time zone. */
function daysAgo(days: number): string {
  const today = localDateOf(new Date(), TIMEZONE);
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
}

describe("receipt business date", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  it("accepts today and up to 31 days back", () => {
    expect(businessDateProblem("2026-12-08", TIMEZONE, now)).toBeNull();
    expect(businessDateProblem("2026-11-07", TIMEZONE, now)).toBeNull();
  });
  it("refuses the future, older days and dates that do not exist", () => {
    expect(businessDateProblem("2026-12-09", TIMEZONE, now)).toMatch(/future/);
    expect(businessDateProblem("2026-11-06", TIMEZONE, now)).toMatch(/31 days/);
    expect(businessDateProblem("2026-02-30", TIMEZONE, now)).toMatch(/not a real date/);
  });
});

/**
 * An end-of-day report read from a photo becomes one order `eod:<date>`,
 * imported like a CSV: items with a recipe use stock, unknown items need a
 * recipe, the same day cannot be imported twice, and undo restores stock.
 */
describe.skipIf(!hasDatabase)("receipt import: one end-of-day order per day", () => {
  let testDb: TestDb;
  let owner: TestUser;
  let restaurant: TestRestaurant;
  let mozzarella: string;
  let margherita: string;
  let importId: string;
  const day = daysAgo(1);

  const as = <T>(fn: Parameters<typeof runAsUser<T>>[2]) => runAsUser(testDb.db, owner.id, fn);
  const stock = async () => stockOf(await as((tx) => stockNow(tx, restaurant.locationId)), mozzarella);
  const importReport = (input: ReceiptImportInput) =>
    as(async (tx) => {
      const prepared = await prepareReceiptImport(tx, restaurant.locationId, TIMEZONE, input);
      return confirmImport(tx, restaurant.locationId, owner.id, {
        fileName: null,
        prepared,
        photo: { path: `${restaurant.locationId}/end-of-day/${input.businessDate}.jpg`, businessDate: input.businessDate },
      });
    });

  beforeAll(async () => {
    testDb = createTestDb();
    owner = await createTestUser("receipt-owner");
    restaurant = await createTestRestaurant(testDb.db, owner, "Receipt Test");
    await as(async (tx) => {
      mozzarella = await createIngredient(
        tx,
        restaurant.locationId,
        ingredientFormSchema.parse({
          name: "Mozzarella",
          baseUnit: "g",
          costAmount: "8",
          costUnit: "kg",
          reorderPoint: "",
          parLevel: "",
          levelUnit: "kg",
          category: "",
          storageArea: "",
        }),
      );
      margherita = await createMenuItem(
        tx,
        restaurant.locationId,
        menuItemFormSchema.parse({ posName: "Margherita", posItemId: "", displayName: "", kind: "item", category: "", price: "" }),
      );
      await saveRecipe(
        tx,
        restaurant.locationId,
        owner.id,
        margherita,
        recipeInputSchema.parse([{ ingredientId: mozzarella, amount: "120", unit: "g" }]),
      );
      await appendMovements(tx, restaurant.locationId, [
        {
          ingredientId: mozzarella,
          qtyDelta: "10000",
          type: "count_adjust",
          occurredAt: new Date(Date.now() - 3 * 86_400_000),
          createdBy: owner.id,
        },
      ]);
    });
  });

  afterAll(async () => {
    await deleteTestRestaurants(testDb.db, [restaurant]);
    await deleteTestUser(owner);
    await testDb.close();
  });

  it("imports the report: chosen items use stock, a cancelled line comes off, unknown items need a recipe", async () => {
    expect(await as((tx) => receiptDateStatus(tx, restaurant.locationId, TIMEZONE, day))).toEqual({
      alreadyImported: false,
      ordersThatDay: 0,
    });

    const result = await importReport({
      businessDate: day,
      lines: [
        { name: "MARGHERITA", qty: 12, menuItemId: margherita },
        { name: "MARGH", qty: 3, menuItemId: margherita },
        { name: "MARGHERITA", qty: -1, menuItemId: margherita },
        { name: "Calzone", qty: 2, menuItemId: null },
        { name: "  CALZONE ", qty: 1, menuItemId: null },
        { name: "Acqua", qty: 1, menuItemId: null },
        { name: "Acqua", qty: -1, menuItemId: null },
      ],
    });
    importId = result.importId;
    expect(result).toMatchObject({ ordersImported: 1, linesImported: 2, linesDepleted: 1, linesWaiting: 1, itemsCreated: ["Calzone"] });
    expect(await stock()).toBe("8320.000"); // 10,000 - 14 x 120

    const [sale] = await as((tx) =>
      tx
        .select()
        .from(sales)
        .where(eq(sales.posOrderId, eodOrderId(day))),
    );
    expect(localDateOf(sale.soldAt, TIMEZONE)).toBe(day);
    const [entry] = await as((tx) => tx.select().from(salesImports).where(eq(salesImports.id, importId)));
    expect(entry).toMatchObject({ source: "photo", businessDate: day, photoPath: `${restaurant.locationId}/end-of-day/${day}.jpg` });
    const lines = await as((tx) =>
      tx
        .select({ name: menuItems.posName, qty: saleLines.qty })
        .from(saleLines)
        .innerJoin(menuItems, eq(menuItems.id, saleLines.menuItemId)),
    );
    expect(lines.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "Calzone", qty: "3.000" },
      { name: "Margherita", qty: "14.000" },
    ]);
  });

  it("the same day cannot be imported twice", async () => {
    expect(await as((tx) => receiptDateStatus(tx, restaurant.locationId, TIMEZONE, day))).toEqual({
      alreadyImported: true,
      ordersThatDay: 0,
    });
    const again = await importReport({ businessDate: day, lines: [{ name: "Margherita", qty: 5, menuItemId: margherita }] });
    expect(again.ordersImported).toBe(0);
    expect(await stock()).toBe("8320.000");
  });

  it("warns about CSV sales on the same day", async () => {
    const other = daysAgo(2);
    const csv = ["Order ID,Date,Time,Item,Quantity", `9001,${other},13:00,Margherita,2`].join("\n");
    const prepared = prepareImport(
      parseCsv(csv),
      {
        orderId: "Order ID",
        itemName: "Item",
        itemId: null,
        quantity: "Quantity",
        soldAt: "Date",
        soldAtTime: "Time",
        dateFormat: "iso",
        decimalSeparator: ".",
      },
      TIMEZONE,
    );
    await as((tx) => confirmImport(tx, restaurant.locationId, owner.id, { fileName: "pos.csv", prepared }));
    expect(await as((tx) => receiptDateStatus(tx, restaurant.locationId, TIMEZONE, other))).toEqual({
      alreadyImported: false,
      ordersThatDay: 1,
    });
  });

  it("refuses a report with nothing left to import, or a menu item from elsewhere", async () => {
    const date = daysAgo(3);
    await expect(
      as((tx) =>
        prepareReceiptImport(tx, restaurant.locationId, TIMEZONE, {
          businessDate: date,
          lines: [{ name: "Margherita", qty: -2, menuItemId: null }],
        }),
      ),
    ).rejects.toThrow(ImportError);
    await expect(
      as((tx) =>
        prepareReceiptImport(tx, restaurant.locationId, TIMEZONE, {
          businessDate: date,
          lines: [{ name: "Margherita", qty: 1, menuItemId: "00000000-0000-4000-8000-000000000000" }],
        }),
      ),
    ).rejects.toThrow("no longer exists");
    await expect(
      as((tx) =>
        prepareReceiptImport(tx, restaurant.locationId, TIMEZONE, {
          businessDate: daysAgo(-1),
          lines: [{ name: "Margherita", qty: 1, menuItemId: null }],
        }),
      ),
    ).rejects.toThrow(/future/);
  });

  it("undo gives the stock back and frees the day", async () => {
    await as((tx) => undoImport(tx, importId));
    expect(await stock()).toBe("9760.000"); // only the CSV's 2 Margherita remain
    expect(await as((tx) => receiptDateStatus(tx, restaurant.locationId, TIMEZONE, day))).toEqual({
      alreadyImported: false,
      ordersThatDay: 0,
    });
  });
});
