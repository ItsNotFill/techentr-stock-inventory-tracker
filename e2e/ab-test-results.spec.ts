import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { runAsUser } from "../lib/db/rls";
import { recordEvent } from "../lib/tracking/record";
import { saveSusResponse } from "../lib/tracking/sus";
import type { UxTask, Variant } from "../lib/db/schema";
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
 * Screenshots of the A/B results page and the survey, desktop and phone, and a check of the CSV route.
 * Skipped unless SCREENSHOTS_DIR is set:
 *   SCREENSHOTS_DIR=docs/screenshots/ab-test npx playwright test ab-test-results
 * Uses a throwaway owner restaurant with a few testers on A and B, removed afterwards.
 */
const OUT = process.env.SCREENSHOTS_DIR;
test.skip(!OUT, "Set SCREENSHOTS_DIR to take screenshots");
test.describe.configure({ timeout: 300_000 });

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const;
const TASKS: UxTask[] = ["import_sales", "log_delivery", "count_stock", "find_top_loss"];

let testDb: TestDb;
let owner: TestUser;
let restaurant: TestRestaurant;
const testers: TestUser[] = [];
let fresh: TestUser;

test.beforeAll(async () => {
  testDb = createTestDb();
  owner = await createTestUser("ab-res-owner", { variant: "A" });
  restaurant = await createTestRestaurant(testDb.db, owner, "Trattoria Results");
  const plan: { variant: Variant; seconds: number; errors: number; finish: boolean }[] = [
    { variant: "A", seconds: 84, errors: 1, finish: true },
    { variant: "A", seconds: 140, errors: 0, finish: true },
    { variant: "A", seconds: 200, errors: 2, finish: false },
    { variant: "B", seconds: 50, errors: 0, finish: true },
    { variant: "B", seconds: 75, errors: 1, finish: true },
  ];
  for (const [index, row] of plan.entries()) {
    const user = await createTestUser(`ab-res-${index}`, { variant: row.variant });
    testers.push(user);
    await addTestMember(testDb.db, restaurant, user, "staff");
    await runAsUser(testDb.db, user.id, async (tx) => {
      const base = { userId: user.id, locationId: restaurant.locationId, variant: row.variant };
      let at = Date.now() - 3_600_000 + index * 600_000;
      for (const task of TASKS) {
        await recordEvent(tx, { ...base, event: "task_started", task }, new Date(at));
        for (let i = 0; i < row.errors; i++) await recordEvent(tx, { ...base, event: "task_error", task, meta: { code: "invalid" } }, new Date(at + 5_000));
        at += row.seconds * 1000;
        if (row.finish) await recordEvent(tx, { ...base, event: "task_completed", task }, new Date(at));
        else await recordEvent(tx, { ...base, event: "task_abandoned", task }, new Date(at));
        at += 10_000;
      }
      if (index !== 2) {
        await saveSusResponse(tx, { ...base, answers: row.variant === "A" ? [3, 3, 3, 3, 3, 3, 3, 3, 3, 3] : [5, 1, 5, 1, 4, 2, 5, 1, 5, 1] });
      }
    });
  }
  fresh = await createTestUser("ab-res-fresh", { variant: "B" });
  await addTestMember(testDb.db, restaurant, fresh, "staff");
});

test.afterAll(async () => {
  await deleteTestRestaurants(testDb.db, [restaurant]);
  for (const user of [owner, fresh, ...testers]) await deleteTestUser(user);
  await testDb.close();
});

async function login(page: Page, user: TestUser) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(user.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

async function context(browser: import("@playwright/test").Browser, name: string, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: name === "phone" ? 2 : 1, hasTouch: name === "phone" });
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.appendChild(style);
    });
  });
  return ctx;
}

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`results page and CSV on ${name}`, async ({ browser }) => {
    const ctx = await context(browser, name, viewport);
    const page = await ctx.newPage();
    await login(page, owner);
    mkdirSync(OUT!, { recursive: true });
    for (const [suffix, query] of [["", ""], ["-all", "?include=all"]] as const) {
      await page.goto(`/reports/experiment${query}`);
      await expect(page.getByRole("heading", { name: "Experiment results" })).toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: "Too few users" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: path.join(OUT!, `results-${name}${suffix}.png`), fullPage: true });
    }

    const response = await ctx.request.get("/reports/experiment/export?file=events");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/csv");
    expect(response.headers()["content-disposition"]).toMatch(/attachment; filename="ab-test-events-\d{4}-\d{2}-\d{2}\.csv"/);
    expect((await response.text()).split("\r\n")[0]).toBe("event_id,created_at,participant,variant,event,task,screen,meta");
    const people = await ctx.request.get("/reports/experiment/export?file=participants");
    expect((await people.text()).split("\r\n")[0]).toBe("participant,variant,task,attempts,completed,errors,first_completed_seconds,fastest_seconds");
    await ctx.close();
  });

  test(`survey on ${name}`, async ({ browser }) => {
    const ctx = await context(browser, name, viewport);
    const page = await ctx.newPage();
    await login(page, fresh);
    await page.goto("/survey");
    await expect(page.getByRole("heading", { name: "How was it?" })).toBeVisible();
    await expect(page.getByRole("group")).toHaveCount(10);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT!, `survey-${name}-empty.png`), fullPage: true });

    // Answer 1 to 9 only: the tenth is reported missing.
    const groups = page.getByRole("group");
    for (let i = 0; i < 9; i++) await groups.nth(i).getByText("Agree", { exact: true }).click();
    await page.getByRole("button", { name: "Send answers" }).click();
    await expect(page.getByText("Missing: 10.")).toBeVisible();
    await page.screenshot({ path: path.join(OUT!, `survey-${name}-missing.png`), fullPage: true });

    await groups.nth(9).getByText("Disagree", { exact: true }).click();
    await page.getByRole("button", { name: "Send answers" }).click();
    await expect(page.getByRole("heading", { name: "Thank you" }).or(page.getByText("Thank you", { exact: true }))).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: path.join(OUT!, `survey-${name}-thanks.png`), fullPage: true });

    await page.goto("/survey");
    await expect(page.getByText("You already answered these questions")).toBeVisible();
    await ctx.close();
  });
}

test("the CSV route refuses a non-owner", async ({ browser }) => {
  const ctx = await context(browser, "desktop", VIEWPORTS.desktop);
  const page = await ctx.newPage();
  await login(page, testers[0]);
  const response = await ctx.request.get("/reports/experiment/export?file=events");
  expect(response.status()).toBe(403);
  await ctx.close();
});
