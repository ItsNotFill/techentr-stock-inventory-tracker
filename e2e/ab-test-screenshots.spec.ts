import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createIngredient } from "../lib/ingredients";
import { ingredientFormSchema } from "../lib/validation/ingredients";
import { setVariant } from "../lib/experiments";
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
 * Uses a throwaway owner restaurant set to Version B, removed afterwards.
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

test.beforeAll(async () => {
  testDb = createTestDb();
  owner = await createTestUser("ab-owner");
  restaurant = await createTestRestaurant(testDb.db, owner, "Trattoria Version B");
  await runAsUser(testDb.db, owner.id, async (tx) => {
    await setVariant(tx, owner.id, "B");
    for (const [name, cost, area] of [["Mozzarella", "8", "Walk-in fridge"], ["Basil", "25", "Walk-in fridge"], ["Flour tipo 00", "1.10", "Dry store"]]) {
      await createIngredient(
        tx,
        restaurant.locationId,
        ingredientFormSchema.parse({ name, baseUnit: "g", costAmount: cost, costUnit: "kg", reorderPoint: "", parLevel: "", levelUnit: "kg", category: "", storageArea: area }),
      );
    }
  });
});

test.afterAll(async () => {
  await deleteTestRestaurants(testDb.db, [restaurant]);
  await deleteTestUser(owner);
  await testDb.close();
});

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`version B on ${name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: name === "phone" ? 2 : 1, hasTouch: name === "phone" });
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
}
