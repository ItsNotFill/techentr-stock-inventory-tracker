import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { seedRestaurant } from "../scripts/seed/restaurant";
import {
  addTestMember,
  createTestDb,
  createTestRestaurant,
  createTestUser,
  deleteTestRestaurants,
  deleteTestUser,
  type TestRestaurant,
  type TestUser,
} from "../tests/helpers/db";

/**
 * Screenshots of the StoQ logo and mark wherever they appear: landing, login,
 * offline, Version A sidebar and top bar (with and without the location
 * switcher), Version B's Today screen. Skipped unless SCREENSHOTS_DIR is set:
 *   SCREENSHOTS_DIR=docs/screenshots/brand npx playwright test brand-screenshots
 */

const OUT = process.env.SCREENSHOTS_DIR;
test.skip(!OUT, "Set SCREENSHOTS_DIR to take screenshots");
test.describe.configure({ mode: "serial", timeout: 300_000 });

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

async function shoot(page: Page, file: string) {
  // Let the logo images finish loading before the picture is taken.
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: path.join(OUT!, file) });
}

async function logIn(browser: Browser, user: TestUser, viewport: typeof DESKTOP): Promise<Page> {
  const context = await browser.newContext({ viewport, hasTouch: viewport === PHONE });
  const page = await context.newPage();
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(user.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  return page;
}

test("public screens: landing, login, offline", async ({ browser }) => {
  mkdirSync(OUT!, { recursive: true });
  for (const [name, viewport] of [
    ["desktop", DESKTOP],
    ["phone", PHONE],
  ] as const) {
    const context = await browser.newContext({ viewport, hasTouch: name === "phone" });
    const page = await context.newPage();
    try {
      await page.goto("/login");
      await expect(page.getByRole("link", { name: "StoQ" })).toBeVisible();
      await shoot(page, `login-${name}.png`);
      if (name === "desktop") {
        await page.goto("/");
        await expect(page.getByRole("heading", { name: "StoQ", level: 1 })).toBeAttached();
        await shoot(page, "landing-desktop.png");
      } else {
        await page.goto("/~offline");
        await expect(page.getByRole("heading", { name: "No connection" })).toBeVisible();
        await shoot(page, "offline-phone.png");
      }
    } finally {
      await context.close();
    }
  }
});

test("signed-in shells: Version A sidebar and top bar, Version B Today, the switcher", async ({ browser }) => {
  mkdirSync(OUT!, { recursive: true });
  const db = createTestDb();
  const [owner, otherOwner, managerA, managerB, multi] = await Promise.all([
    createTestUser("brand-owner"),
    createTestUser("brand-owner2"),
    createTestUser("brand-a", { variant: "A" }),
    createTestUser("brand-b", { variant: "B" }),
    createTestUser("brand-multi", { variant: "A" }),
  ]);
  const restaurants: TestRestaurant[] = [];
  try {
    const main = await createTestRestaurant(db.db, owner, "Pizzeria Basilico");
    restaurants.push(main);
    const second = await createTestRestaurant(db.db, otherOwner, "Pizzeria Centro");
    restaurants.push(second);
    await addTestMember(db.db, main, managerA, "manager");
    await addTestMember(db.db, main, managerB, "manager");
    await addTestMember(db.db, main, multi, "manager");
    await addTestMember(db.db, second, multi, "manager");
    await seedRestaurant(db.db, {
      locationId: main.locationId,
      timezone: "Europe/Amsterdam",
      ownerId: owner.id,
      managerId: managerA.id,
      staffId: owner.id,
      countClientId: randomUUID(),
    });

    let page = await logIn(browser, managerA, DESKTOP);
    await page.goto("/dashboard");
    await expect(page.getByRole("complementary").getByRole("img", { name: "StoQ" })).toBeVisible();
    await shoot(page, "a-sidebar-desktop.png");
    await page.context().close();

    page = await logIn(browser, managerA, PHONE);
    await page.goto("/dashboard");
    await expect(page.getByRole("banner").getByRole("img", { name: "StoQ" }).filter({ visible: true })).toBeVisible();
    await shoot(page, "a-topbar-phone.png");
    await page.context().close();

    for (const [name, viewport] of [
      ["desktop", DESKTOP],
      ["phone", PHONE],
    ] as const) {
      page = await logIn(browser, managerB, viewport);
      await page.goto("/today");
      await expect(page.getByRole("progressbar", { name: "Jobs done today" })).toBeVisible();
      await shoot(page, `b-today-${name}.png`);
      await page.context().close();
    }

    page = await logIn(browser, multi, DESKTOP);
    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: /^Location: .*Change location$/ }).filter({ visible: true })).toBeVisible();
    await shoot(page, "a-sidebar-switcher-desktop.png");
    await page.context().close();
  } finally {
    await deleteTestRestaurants(db.db, restaurants);
    await Promise.all([owner, otherOwner, managerA, managerB, multi].map(deleteTestUser));
    await db.close();
  }
});
