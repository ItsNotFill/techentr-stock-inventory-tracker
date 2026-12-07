import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { locations, memberships, uxEvents } from "../lib/db/schema";
import { AB_MISSING, AB_TIMEZONE } from "../scripts/seed/ab-test";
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
 * The A/B test's four tasks (docs/ab-test/task-sheet.md) through the real
 * screens, once in each version, on the same data the participants get: a
 * researcher owns two restaurants of one organization, each a fresh copy of
 * the pizzeria (DECISIONS.md 106), with one participant each. Afterwards the
 * events say all four tasks were completed in the right version, and the
 * researcher's results count both people.
 */

test.describe.configure({ mode: "serial", timeout: 300_000 });

const shown = (locator: Locator) => locator.filter({ visible: true }).first();
const SALES_FILE = path.resolve("scripts/seed/sample-sales-day2.csv");
const TASKS = ["count_stock", "find_top_loss", "import_sales", "log_delivery"];

let testDb: TestDb;
let researcher: TestUser;
let participantA: TestUser;
let participantB: TestUser;
let restaurantA: TestRestaurant;
let restaurantB: TestRestaurant;

test.beforeAll(async () => {
  testDb = createTestDb();
  [researcher, participantA, participantB] = await Promise.all([
    createTestUser("ab-tasks-researcher"),
    createTestUser("ab-tasks-a", { variant: "A" }),
    createTestUser("ab-tasks-b", { variant: "B" }),
  ]);
  restaurantA = await createTestRestaurant(testDb.db, researcher, "AB tasks A");
  const [second] = await testDb.db
    .insert(locations)
    .values({ orgId: restaurantA.organizationId, name: `AB tasks B ${randomUUID().slice(0, 8)}`, timezone: AB_TIMEZONE, posProvider: "demo" })
    .returning({ id: locations.id });
  restaurantB = { organizationId: restaurantA.organizationId, locationId: second.id };
  await testDb.db.insert(memberships).values({ userId: researcher.id, locationId: restaurantB.locationId, role: "owner" });
  await addTestMember(testDb.db, restaurantA, participantA, "manager");
  await addTestMember(testDb.db, restaurantB, participantB, "manager");
  for (const [restaurant, participant] of [
    [restaurantA, participantA],
    [restaurantB, participantB],
  ] as const) {
    await seedRestaurant(testDb.db, {
      locationId: restaurant.locationId,
      timezone: AB_TIMEZONE,
      ownerId: researcher.id,
      managerId: researcher.id,
      staffId: participant.id,
      countClientId: randomUUID(),
      missing: AB_MISSING,
    });
  }
});

test.afterAll(async () => {
  await deleteTestRestaurants(testDb.db, [restaurantA, restaurantB]);
  await Promise.all([researcher, participantA, participantB].map(deleteTestUser));
  await testDb.close();
});

async function logIn(browser: Browser, user: TestUser, landing: RegExp): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(user.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(landing, { timeout: 30_000 });
  return page;
}

async function completedTasks(user: TestUser) {
  const rows = await testDb.db
    .select({ task: uxEvents.task, variant: uxEvents.variant })
    .from(uxEvents)
    .where(and(eq(uxEvents.userId, user.id), eq(uxEvents.event, "task_completed")));
  return rows;
}

test("Version A: the four tasks", async ({ browser }) => {
  const page = await logIn(browser, participantA, /\/dashboard$/);

  await test.step("1. import yesterday's sales", async () => {
    await shown(page.getByRole("link", { name: "Import sales" })).click();
    await page.waitForLoadState("networkidle");
    await page.locator('input[type="file"]').filter({ visible: true }).first().setInputFiles({
      name: "sales.csv",
      mimeType: "text/csv",
      buffer: readFileSync(SALES_FILE),
    });
    await shown(page.getByRole("button", { name: "Check file" })).click();
    await shown(page.getByRole("button", { name: /^Import \d+ orders?$/ })).click();
    await expect(shown(page.getByText(/^Imported \d+ orders?/))).toBeVisible();
  });

  await test.step("2. log the delivery", async () => {
    await shown(page.getByRole("link", { name: "Deliveries" })).click();
    await expect(shown(page.getByRole("heading", { name: "Log delivery" }))).toBeVisible();
    await shown(page.getByLabel("Ingredient")).selectOption({ label: "Mozzarella" });
    await shown(page.getByLabel("Unit", { exact: true })).selectOption({ label: "Case 10×1 kg" });
    await shown(page.getByRole("textbox", { name: "Amount" })).fill("2");
    await shown(page.getByRole("button", { name: "Add another item" })).click();
    await page.getByLabel("Ingredient").filter({ visible: true }).nth(1).selectOption({ label: "Basil" });
    await page.getByRole("textbox", { name: "Amount" }).filter({ visible: true }).nth(1).fill("6");
    await shown(page.getByRole("button", { name: "Log delivery" })).click();
    await expect(shown(page.getByText("Delivery logged: 2 items added to stock."))).toBeVisible();
  });

  await test.step("3. find the biggest loss and open it", async () => {
    await shown(page.getByRole("link", { name: "Unexplained usage" })).click();
    await shown(page.getByRole("link", { name: "See details" })).click();
    await expect(shown(page.getByText("House red wine"))).toBeVisible();
    await expect(shown(page.getByText("−€9.00"))).toBeVisible();
    await shown(page.getByRole("link", { name: "Ingredients" })).click();
    await shown(page.getByRole("link", { name: "House red wine" })).click();
    await expect(page).toHaveURL(/\/ingredients\/[0-9a-f-]{36}$/);
    await expect(shown(page.getByRole("heading", { name: "House red wine" }))).toBeVisible();
  });

  await test.step("4. count the walk-in fridge and submit", async () => {
    await shown(page.getByRole("link", { name: "Count" })).click();
    await shown(page.getByRole("button", { name: "Start a count" })).click();
    await page.getByRole("textbox", { name: "Mozzarella", exact: true }).fill("3000");
    await page.getByRole("textbox", { name: "Gorgonzola", exact: true }).fill("800");
    await page.getByRole("textbox", { name: "Fontina", exact: true }).fill("600");
    await page.getByRole("textbox", { name: "Basil", exact: true }).fill("200");
    await page.getByRole("textbox", { name: "Basil", exact: true }).blur();
    await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Submit count" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Submit count" }).click();
    await expect(shown(page.getByText("Waiting for approval"))).toBeVisible();
  });

  await expect.poll(async () => (await completedTasks(participantA)).map((row) => row.task).sort()).toEqual(TASKS);
  expect((await completedTasks(participantA)).every((row) => row.variant === "A")).toBe(true);
  await page.context().close();
});

test("Version B: the four tasks", async ({ browser }) => {
  const page = await logIn(browser, participantB, /\/today$/);
  await expect(page.getByText("0 of 4 done")).toBeVisible();

  await test.step("2. log the delivery", async () => {
    await page.goto("/today/delivery");
    await expect(page.getByRole("heading", { name: "What arrived?" })).toBeVisible();
    await page.getByRole("button", { name: /Mozzarella/ }).click();
    await page.getByRole("radio", { name: /Case 10×1 kg/ }).click();
    await page.getByRole("textbox", { name: "How many packs?" }).fill("2");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Add another item" }).click();
    await page.getByRole("button", { name: /Basil/ }).click();
    await page.getByRole("textbox", { name: "How many packs?" }).fill("6");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByText("Delivery logged: 2 items added to stock.")).toBeVisible();
    await page.getByRole("link", { name: "Back to Today" }).click();
  });

  await test.step("3. find the biggest loss and open it", async () => {
    await page.goto("/today/losses");
    const top = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "See ingredient" }) }).first();
    await expect(top).toContainText("House red wine");
    await expect(top).toContainText("€9.00");
    await top.getByRole("link", { name: "See ingredient" }).click();
    await expect(page).toHaveURL(/\/ingredients\/[0-9a-f-]{36}$/);
  });

  await expect
    .poll(async () => (await completedTasks(participantB)).map((row) => row.task).sort())
    .toEqual(["find_top_loss", "log_delivery"]);
  expect((await completedTasks(participantB)).every((row) => row.variant === "B")).toBe(true);
  await page.context().close();
});

test("the researcher's results count both people", async ({ browser }) => {
  const page = await logIn(browser, researcher, /\/dashboard$/);
  await page.goto("/settings");
  await shown(page.getByRole("link", { name: "See the results" })).click();
  await expect(page.getByRole("heading", { name: "Experiment results" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Version A has 1 person and Version B has 1" })).toBeVisible();

  const response = await page.request.get("/reports/experiment/export?file=participants");
  expect(response.status()).toBe(200);
  const lines = (await response.text()).trim().split(/\r?\n/);
  const completed = lines.slice(1).map((line) => line.split(",")).filter((cells) => cells[4] === "1");
  expect(completed.filter((cells) => cells[1] === "A").map((cells) => cells[2]).sort()).toEqual(TASKS);
  expect(completed.filter((cells) => cells[1] === "B").length).toBeGreaterThanOrEqual(2);
  await page.context().close();
});
