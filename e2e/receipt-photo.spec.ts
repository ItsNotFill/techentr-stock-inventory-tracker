import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { seedRestaurant } from "../scripts/seed/restaurant";
import {
  addTestMember,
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
 * Importing an end-of-day report from a photo (/import/photo, DECISIONS.md
 * 110), with the real text reader: Tesseract is downloaded from its CDN on
 * first use, so the reading step is given up to two minutes.
 * The expected lines are in docs/receipts/answers.md.
 */

test.describe.configure({ mode: "serial", timeout: 300_000 });

const RECEIPT_01 = [
  ["Margherita", "14"],
  ["Diavola", "7"],
  ["Quattro Formaggi", "5"],
  ["Capricciosa", "4"],
  ["Cola 33cl", "11"],
  ["Beer 33cl", "9"],
  ["Tiramisu", "3"],
];

let testDb: TestDb;
let owner: TestUser;
let manager: TestUser;
let restaurant: TestRestaurant;

test.beforeAll(async () => {
  testDb = createTestDb();
  [owner, manager] = await Promise.all([createTestUser("receipt-owner"), createTestUser("receipt-manager", { variant: "A" })]);
  restaurant = await createTestRestaurant(testDb.db, owner, "Receipt photo");
  await addTestMember(testDb.db, restaurant, manager, "manager");
  await seedRestaurant(testDb.db, {
    locationId: restaurant.locationId,
    timezone: "Europe/Amsterdam",
    ownerId: owner.id,
    managerId: manager.id,
    staffId: owner.id,
    countClientId: randomUUID(),
  });
});

test.afterAll(async () => {
  await deleteTestRestaurants(testDb.db, [restaurant]);
  await Promise.all([owner, manager].map(deleteTestUser));
  await testDb.close();
});

async function openPhotoScreen(page: Page) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(manager.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(manager.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  await page.goto("/import");
  await page.getByRole("link", { name: "Import from a photo" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Import from a photo" }).filter({ visible: true })).toBeVisible();
}

/** A day a few days back in the restaurant's timezone, so the report's own date never matters. */
function daysAgo(days: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(Date.now() - days * 86_400_000));
  return parts;
}

test("receipt 01: read, checked, imported", async ({ page }) => {
  await openPhotoScreen(page);
  await page.locator('input[type="file"]').filter({ visible: true }).first().setInputFiles(path.resolve("docs/receipts/receipt-01.png"));

  await expect(page.getByRole("heading", { name: /^Lines \(\d+\)$/ })).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole("heading", { name: `Lines (${RECEIPT_01.length})` })).toBeVisible();
  for (const [index, [name, qty]] of RECEIPT_01.entries()) {
    await expect(page.getByLabel(`Quantity ${index + 1}`, { exact: true })).toHaveValue(qty);
    await expect(page.getByLabel(`Menu item ${index + 1}`, { exact: true }).locator("option:checked")).toHaveText(new RegExp(`^${name.split(" ")[0]}`));
  }
  // Everything was matched to a menu item: nothing needs a recipe.
  await expect(page.locator("[data-slot=badge]", { hasText: "Needs recipe" })).toHaveCount(0);

  await page.getByLabel("Business date").fill(daysAgo(4));
  await expect(page.getByRole("button", { name: "Import 7 lines" })).toBeEnabled();
  await page.getByRole("button", { name: "Import 7 lines" }).click();

  await expect(page.getByRole("heading", { name: /^Imported 7 lines from the photo$/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("6 lines used stock.")).toBeVisible();
  // The seeded pizzeria has no recipe for one of the seven items.
  await expect(page.getByText("1 line waits for a recipe.")).toBeVisible();

  await page.getByRole("link", { name: "See the import history" }).click();
  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByRole("heading", { name: "Import history" }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Imported", { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test("a day that is already imported cannot be imported again", async ({ page }) => {
  await openPhotoScreen(page);
  await page.locator('input[type="file"]').filter({ visible: true }).first().setInputFiles(path.resolve("docs/receipts/receipt-01.png"));
  await expect(page.getByRole("heading", { name: /^Lines \(\d+\)$/ })).toBeVisible({ timeout: 150_000 });
  await page.getByLabel("Business date").fill(daysAgo(4));
  await expect(page.getByText("A report for this day is already imported.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Import \d+ lines$/ })).toBeDisabled();
});

test("receipt 10: only totals, nothing to import", async ({ page }) => {
  await openPhotoScreen(page);
  await page.locator('input[type="file"]').filter({ visible: true }).first().setInputFiles(path.resolve("docs/receipts/receipt-10.png"));
  await expect(page.getByText(/has only totals, so it cannot be imported/)).toBeVisible({ timeout: 150_000 });
  await expect(page.getByRole("button", { name: /^Import \d+ lines$/ })).toBeDisabled();
  await page.getByRole("button", { name: "Add a line" }).click();
  await expect(page.getByLabel("Name 1", { exact: true })).toBeVisible();
});
