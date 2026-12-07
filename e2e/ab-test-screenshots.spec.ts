import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { approveCount, saveCountEntries, startCount, submitCount } from "../lib/counts";
import { addPackSize, createIngredient } from "../lib/ingredients";
import { packSizeFormSchema, ingredientFormSchema } from "../lib/validation/ingredients";
import { runAsUser } from "../lib/db/rls";
import {
  createTestDb,
  createTestRestaurant,
  createTestUser,
  deleteTestRestaurants,
  deleteTestUser,
  type TestDb,
  type TestRestaurant,
  type TestUser,
} from "../tests/helpers/db";

/**
 * Screenshots of Version B's screens, desktop and phone. Skipped unless SCREENSHOTS_DIR is set:
 *   SCREENSHOTS_DIR=docs/screenshots/ab-test npx playwright test ab-test-screenshots
 * Each run uses a throwaway owner restaurant set to Version B, removed afterwards.
 * It has three ingredients with pack sizes and two approved counts, the second with losses.
 */
const OUT = process.env.SCREENSHOTS_DIR;
test.skip(!OUT, "Set SCREENSHOTS_DIR to take screenshots");
test.describe.configure({ timeout: 300_000 });

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const SCREENS = ["today", "reports", "manage", "ingredients"] as const;

let testDb: TestDb;
let owner: TestUser;
let restaurant: TestRestaurant;

const INGREDIENTS = [
  { name: "Mozzarella", cost: "8", area: "Walk-in fridge", pack: { label: "Bag 2 kg", amount: "2", unit: "kg" }, first: "9", second: "6.5" },
  { name: "Basil", cost: "25", area: "Walk-in fridge", pack: { label: "Box 250 g", amount: "250", unit: "g" }, first: "1", second: "0.55" },
  { name: "Flour tipo 00", cost: "1.10", area: "Dry store", pack: { label: "Sack 25 kg", amount: "25", unit: "kg" }, first: "50", second: "47" },
] as const;

test.beforeEach(async () => {
  testDb = createTestDb();
  owner = await createTestUser("ab-owner", { variant: "B" });
  restaurant = await createTestRestaurant(testDb.db, owner, "Trattoria Version B");
  const loc = restaurant.locationId;
  await runAsUser(testDb.db, owner.id, async (tx) => {
    const ids: string[] = [];
    for (const item of INGREDIENTS) {
      const id = await createIngredient(
        tx,
        loc,
        ingredientFormSchema.parse({ name: item.name, baseUnit: "g", costAmount: item.cost, costUnit: "kg", reorderPoint: "", parLevel: "", levelUnit: "kg", category: "", storageArea: item.area }),
      );
      await addPackSize(tx, loc, id, packSizeFormSchema.parse({ ...item.pack, isDefault: true }));
      ids.push(id);
    }
    // Two approved counts, days ago: the first is the opening count, the second is lower than expected.
    for (const [which, daysAgo] of [["first", 3], ["second", 2]] as const) {
      const sessionId = await startCount(tx, loc, owner.id, randomUUID());
      await saveCountEntries(
        tx,
        loc,
        owner.id,
        sessionId,
        INGREDIENTS.map((item, index) => ({ ingredientId: ids[index], amount: item[which], unit: "kg" })),
      );
      await submitCount(tx, loc, owner.id, sessionId, new Date(Date.now() - daysAgo * 24 * 3_600_000));
      await approveCount(tx, loc, owner.id, sessionId);
    }
  });
});

test.afterEach(async () => {
  await deleteTestRestaurants(testDb.db, [restaurant]);
  await deleteTestUser(owner);
  await testDb.close();
});

async function openPage(browser: import("@playwright/test").Browser, name: keyof typeof VIEWPORTS): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORTS[name], deviceScaleFactor: name === "phone" ? 2 : 1, hasTouch: name === "phone" });
  await context.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.appendChild(style);
    });
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(owner.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  mkdirSync(OUT!, { recursive: true });
  return page;
}

for (const [name, viewport] of Object.entries(VIEWPORTS) as [keyof typeof VIEWPORTS, unknown][]) {
  void viewport;
  test(`version B on ${name}`, async ({ browser }) => {
    const page = await openPage(browser, name);
    for (const screen of SCREENS) {
      await page.goto(`/${screen}`);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("navigation", { name: "Main" }).locator("[aria-current=page]")).toBeVisible();
      await page.waitForTimeout(800);
      // No sideways scrolling, and exactly one visible Main navigation.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1);
      await page.screenshot({ path: path.join(OUT!, `b-${name}-${screen}.png`), fullPage: true });
    }
  });

  test(`version B Today and flows on ${name}`, async ({ browser }) => {
    const page = await openPage(browser, name);
    const shot = async (label: string, fullPage = false) => {
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: path.join(OUT!, `b-${name}-${label}.png`), fullPage });
    };

    // Today: nothing done, then "No delivery today", then undone again.
    await page.goto("/today");
    await expect(page.getByText("0 of 4 done")).toBeVisible();
    await shot("today-1-nothing-done", true);
    await page.getByRole("button", { name: "No delivery today" }).click();
    await expect(page.getByText("1 of 4 done")).toBeVisible();
    await shot("today-2-no-delivery", true);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("0 of 4 done")).toBeVisible();

    // Check losses.
    await page.goto("/today/losses");
    await expect(page.getByRole("heading", { name: "The biggest losses" })).toBeVisible();
    await expect(page.getByRole("link", { name: "See ingredient" }).first()).toBeVisible();
    await shot("losses-1-biggest");
    await page.getByRole("button", { name: "Done checking" }).click();
    await expect(page.getByRole("heading", { name: "All done" })).toBeVisible();
    await shot("losses-2-done");

    // Log delivery.
    await page.goto("/today/delivery");
    await expect(page.getByRole("heading", { name: "What arrived?" })).toBeVisible();
    await shot("delivery-1-ingredient");
    await page.getByRole("button", { name: /Mozzarella/ }).click();
    await expect(page.getByRole("heading", { name: "How much?" })).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Enter how much.")).toBeVisible();
    await shot("delivery-2-amount-error");
    await page.getByRole("textbox", { name: "How many packs?" }).fill("3");
    await shot("delivery-2-amount");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("heading", { name: "Anything else?" })).toBeVisible();
    await page.getByRole("button", { name: "Add another item" }).click();
    await page.getByRole("button", { name: /Basil/ }).click();
    await page.getByRole("radio", { name: /Loose, in g/ }).click();
    await page.getByRole("textbox", { name: "How many g?" }).fill("500");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("textbox", { name: "Supplier (optional)" }).fill("Fresh Foods");
    await shot("delivery-3-review", true);
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByRole("heading", { name: "All done" })).toBeVisible();
    await expect(page.getByText("Delivery logged: 2 items added to stock.")).toBeVisible();
    await shot("delivery-4-done");

    await page.getByRole("link", { name: "Back to Today" }).click();
    await expect(page.getByText("2 of 4 done")).toBeVisible();
    await shot("today-3-after", true);
  });
}
