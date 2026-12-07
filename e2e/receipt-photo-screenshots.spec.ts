import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { seedRestaurant } from "../scripts/seed/restaurant";
import {
  addTestMember,
  createTestDb,
  createTestRestaurant,
  createTestUser,
  deleteTestRestaurants,
  deleteTestUser,
} from "../tests/helpers/db";

/**
 * Screenshots of /import/photo, desktop and phone. Skipped unless SCREENSHOTS_DIR is set:
 *   SCREENSHOTS_DIR=docs/screenshots/receipt-photo npx playwright test receipt-photo-screenshots
 */

const OUT = process.env.SCREENSHOTS_DIR;
test.skip(!OUT, "Set SCREENSHOTS_DIR to take screenshots");
test.describe.configure({ timeout: 300_000 });

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const;

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`receipt photo screens, ${name}`, async ({ browser }) => {
    mkdirSync(OUT!, { recursive: true });
    const db = createTestDb();
    const [owner, manager] = await Promise.all([createTestUser("rps-owner"), createTestUser("rps-manager", { variant: "A" })]);
    const restaurant = await createTestRestaurant(db.db, owner, "Receipt shots");
    await addTestMember(db.db, restaurant, manager, "manager");
    await seedRestaurant(db.db, {
      locationId: restaurant.locationId,
      timezone: "Europe/Amsterdam",
      ownerId: owner.id,
      managerId: manager.id,
      staffId: owner.id,
      countClientId: randomUUID(),
    });
    const context = await browser.newContext({ viewport, hasTouch: name === "phone" });
    const page = await context.newPage();
    try {
      await page.goto("/login");
      await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(manager.email);
      await page.getByRole("textbox", { name: "Password", exact: true }).fill(manager.password);
      await page.getByRole("button", { name: "Log in" }).click();
      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
      await page.goto("/import/photo");
      await expect(page.getByRole("button", { name: /Take or choose a photo/ }).or(page.getByText("Take or choose a photo")).first()).toBeVisible();
      await page.screenshot({ path: path.join(OUT!, `${name}-1-start.png`), fullPage: true });

      await page.locator('input[type="file"]').filter({ visible: true }).first().setInputFiles(path.resolve("docs/receipts/receipt-01.png"));
      await expect(page.getByRole("heading", { name: "Lines (7)" })).toBeVisible({ timeout: 150_000 });
      await page.getByLabel("Menu item 7", { exact: true }).selectOption({ label: "New item: needs recipe" });
      await page.getByLabel("Business date").fill("2026-11-16");
      await expect(page.getByText(/from a CSV import/)).toBeVisible();
      await page.screenshot({ path: path.join(OUT!, `${name}-2-review-date-warning.png`), fullPage: true });

      await page.getByLabel("Business date").fill("2026-12-04");
      await expect(page.getByText(/from a CSV import/)).toHaveCount(0);
      await page.screenshot({ path: path.join(OUT!, `${name}-3-review.png`), fullPage: true });
      await page.getByRole("button", { name: "Import 7 lines" }).click();
      await expect(page.getByRole("heading", { name: /^Imported 7 lines/ })).toBeVisible({ timeout: 30_000 });
      await page.screenshot({ path: path.join(OUT!, `${name}-4-result.png`), fullPage: true });
    } finally {
      await context.close();
      await deleteTestRestaurants(db.db, [restaurant]);
      await Promise.all([owner, manager].map(deleteTestUser));
      await db.close();
    }
  });
}
