import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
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
 * "How the kitchen is doing": the owner's four charts show on the landing page
 * of both versions (Dashboard in A, Today in B) and never for a manager.
 * Set OWNER_CHARTS_SHOTS=<folder> to also save screenshots.
 */

test.describe.configure({ mode: "serial", timeout: 180_000 });

const TITLES = ["Sales and food cost", "Unexplained usage per count", "Waste", "Purchases against usage"];
const SHOTS = process.env.OWNER_CHARTS_SHOTS;

let testDb: TestDb;
const users: Record<"ownerA" | "managerA" | "ownerB" | "managerB", TestUser> = {} as never;
let restaurantA: TestRestaurant;
let restaurantB: TestRestaurant;

test.beforeAll(async () => {
  testDb = createTestDb();
  const [ownerA, managerA, ownerB, managerB] = await Promise.all([
    createTestUser("charts-owner-a", { variant: "A" }),
    createTestUser("charts-manager-a", { variant: "A" }),
    createTestUser("charts-owner-b", { variant: "B" }),
    createTestUser("charts-manager-b", { variant: "B" }),
  ]);
  Object.assign(users, { ownerA, managerA, ownerB, managerB });
  restaurantA = await createTestRestaurant(testDb.db, ownerA, "Charts A");
  restaurantB = await createTestRestaurant(testDb.db, ownerB, "Charts B");
  await addTestMember(testDb.db, restaurantA, managerA, "manager");
  await addTestMember(testDb.db, restaurantB, managerB, "manager");
  for (const [restaurant, owner] of [
    [restaurantA, ownerA],
    [restaurantB, ownerB],
  ] as const) {
    await seedRestaurant(testDb.db, {
      locationId: restaurant.locationId,
      timezone: "Europe/Amsterdam",
      ownerId: owner.id,
      managerId: owner.id,
      staffId: owner.id,
      countClientId: randomUUID(),
    });
  }
});

test.afterAll(async () => {
  await deleteTestRestaurants(testDb.db, [restaurantA, restaurantB]);
  await Promise.all(Object.values(users).map(deleteTestUser));
  await testDb.close();
});

async function logIn(browser: Browser, user: TestUser, landing: RegExp, width = 1280): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 800 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(user.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(landing, { timeout: 30_000 });
  return page;
}

/** Elements that stick out past the right edge of the window: none means no sideways scroll. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...(document.documentElement.scrollWidth > window.innerWidth
      ? [`page scrolls: ${document.documentElement.scrollWidth} > ${window.innerWidth}`]
      : []),
    ...[...document.querySelectorAll("body *")]
      .filter(
        (el) =>
          el.getBoundingClientRect().width > 0 &&
          el.getBoundingClientRect().right > window.innerWidth + 1 &&
          !el.closest("[aria-hidden=true], .sr-only"),
      )
      .slice(0, 5)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`),
  ]);
}

async function expectCharts(page: Page, shown: boolean) {
  await page.waitForLoadState("networkidle");
  for (const title of TITLES) {
    const heading = page
      .locator("[data-slot=card-title]")
      .filter({ hasText: new RegExp(`^${title}$`) })
      .filter({ visible: true });
    if (shown) await expect(heading.first()).toBeVisible({ timeout: 30_000 });
    else await expect(heading).toHaveCount(0);
  }
}

for (const [version, owner, manager, landing] of [
  ["A", "ownerA", "managerA", /\/dashboard$/],
  ["B", "ownerB", "managerB", /\/today$/],
] as const) {
  test(`Version ${version}: the owner sees the four charts, the manager does not`, async ({ browser }) => {
    const ownerPage = await logIn(browser, users[owner], landing);
    await expect(ownerPage.getByRole("heading", { name: "How the kitchen is doing" }).filter({ visible: true })).toBeVisible({
      timeout: 30_000,
    });
    await expectCharts(ownerPage, true);
    // No sideways scroll on the page.
    expect(await overflowing(ownerPage)).toEqual([]);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await ownerPage.getByRole("heading", { name: "How the kitchen is doing" }).filter({ visible: true }).scrollIntoViewIfNeeded();
      await ownerPage.screenshot({ path: `${SHOTS}/version-${version}-desktop.png`, fullPage: true });
    }
    await ownerPage.context().close();

    const phone = await logIn(browser, users[owner], landing, 390);
    await expectCharts(phone, true);
    expect(await overflowing(phone)).toEqual([]);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/version-${version}-phone.png`, fullPage: true });
    await phone.context().close();

    const managerPage = await logIn(browser, users[manager], landing);
    await expectCharts(managerPage, false);
    await expect(managerPage.getByRole("heading", { name: "How the kitchen is doing" })).toHaveCount(0);
    await managerPage.context().close();
  });
}
