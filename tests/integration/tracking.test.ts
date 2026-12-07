import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsUser } from "@/lib/db/rls";
import { susResponses, uxEvents } from "@/lib/db/schema";
import { getTodayJobs, markDailyJob, unmarkDailyJob } from "@/lib/today";
import { recordEvent } from "@/lib/tracking/record";
import { getExperimentResults } from "@/lib/tracking/results";
import { saveSusResponse } from "@/lib/tracking/sus";
import {
  addTestMember,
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

/** Event tracking, SUS answers and Today marks (stage 8, DECISIONS.md 105), against the real database. */
describe.skipIf(!hasDatabase)("A/B tracking", () => {
  let testDb: TestDb;
  let owner: TestUser;
  let staff: TestUser;
  let otherOwner: TestUser;
  let restaurant: TestRestaurant;
  let otherRestaurant: TestRestaurant;

  const as = <T>(user: TestUser, fn: Parameters<typeof runAsUser<T>>[2]) => runAsUser(testDb.db, user.id, fn);
  const event = (user: TestUser, extra: Partial<Parameters<typeof recordEvent>[1]>) => ({
    userId: user.id,
    locationId: restaurant.locationId,
    variant: "B" as const,
    event: "screen_view" as const,
    ...extra,
  });

  beforeAll(async () => {
    testDb = createTestDb();
    [owner, staff, otherOwner] = await Promise.all([
      createTestUser("trk-owner"),
      createTestUser("trk-staff", { variant: "B" }),
      createTestUser("trk-other"),
    ]);
    restaurant = await createTestRestaurant(testDb.db, owner, "Tracking One");
    otherRestaurant = await createTestRestaurant(testDb.db, otherOwner, "Tracking Other");
    await addTestMember(testDb.db, restaurant, staff, "staff");
  });

  afterAll(async () => {
    await deleteTestRestaurants(testDb.db, [restaurant, otherRestaurant]);
    await Promise.all([owner, staff, otherOwner].map(deleteTestUser));
    await testDb.close();
  });

  it("skips a second start of an open attempt, and starts again after it ends", async () => {
    const t0 = new Date();
    const plus = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
    expect(await as(staff, (tx) => recordEvent(tx, event(staff, { event: "task_started", task: "count_stock" }), t0))).toBe(true);
    expect(await as(staff, (tx) => recordEvent(tx, event(staff, { event: "task_started", task: "count_stock" }), plus(1)))).toBe(false);
    expect(await as(staff, (tx) => recordEvent(tx, event(staff, { event: "task_completed", task: "count_stock" }), plus(2)))).toBe(true);
    expect(await as(staff, (tx) => recordEvent(tx, event(staff, { event: "task_started", task: "count_stock" }), plus(3)))).toBe(true);
    // An open attempt older than 30 minutes no longer holds a new start back.
    expect(await as(staff, (tx) => recordEvent(tx, event(staff, { event: "task_started", task: "count_stock" }), plus(40)))).toBe(true);
  });

  it("lets nobody write events as someone else or into another restaurant", async () => {
    await expect(as(staff, (tx) => recordEvent(tx, event(owner, {})))).rejects.toThrow();
    await expect(as(staff, (tx) => recordEvent(tx, { ...event(staff, {}), locationId: otherRestaurant.locationId }))).rejects.toThrow();
  });

  it("shows events to the owner, staff only their own, and other owners nothing", async () => {
    await as(owner, (tx) => recordEvent(tx, { ...event(owner, {}), variant: "A" }));
    const forOwner = await as(owner, (tx) => tx.select().from(uxEvents));
    expect(new Set(forOwner.map((row) => row.userId))).toEqual(new Set([owner.id, staff.id]));
    const forStaff = await as(staff, (tx) => tx.select().from(uxEvents));
    expect(new Set(forStaff.map((row) => row.userId))).toEqual(new Set([staff.id]));
    expect(await as(otherOwner, (tx) => tx.select().from(uxEvents))).toEqual([]);
  });

  it("saves and replaces SUS answers with their score", async () => {
    expect(await as(staff, (tx) => saveSusResponse(tx, { userId: staff.id, locationId: restaurant.locationId, variant: "B", answers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2] }))).toBe(75);
    expect(await as(staff, (tx) => saveSusResponse(tx, { userId: staff.id, locationId: restaurant.locationId, variant: "B", answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] }))).toBe(100);
    const rows = await as(owner, (tx) => tx.select().from(susResponses));
    expect(rows.map((row) => [row.userId, row.score])).toEqual([[staff.id, "100.0"]]);
  });

  it("works out the results per variant and leaves owners out when asked", async () => {
    const all = await as(owner, (tx) => getExperimentResults(tx, restaurant.locationId, { excludeDemoAndOwners: false }));
    const b = all.stats.find((row) => row.variant === "B")!;
    expect(b.users).toBe(1);
    expect(b.susAverage).toBe(100);
    expect(b.tasks.find((task) => task.task === "count_stock")).toMatchObject({ attempts: 3, completed: 1 });
    expect(all.stats.find((row) => row.variant === "A")!.users).toBe(1);

    const testersOnly = await as(owner, (tx) => getExperimentResults(tx, restaurant.locationId, { excludeDemoAndOwners: true }));
    expect(testersOnly.stats.find((row) => row.variant === "A")!.users).toBe(0);
    expect(testersOnly.excludedUsers).toBe(1);
    expect([...testersOnly.labels.values()]).toEqual(["P01"]);
  });

  it("ticks deliveries with 'No delivery today' and losses when marked, for the local day", async () => {
    const tz = "Europe/Amsterdam";
    const before = await as(staff, (tx) => getTodayJobs(tx, restaurant.locationId, tz));
    expect(before.map((job) => [job.key, job.doneAt])).toEqual([
      ["import_sales", null],
      ["log_deliveries", null],
      ["count_stock", null],
      ["check_losses", null],
    ]);
    await as(staff, (tx) => markDailyJob(tx, restaurant.locationId, staff.id, "no_delivery", tz));
    await as(staff, (tx) => markDailyJob(tx, restaurant.locationId, staff.id, "no_delivery", tz));
    await as(owner, (tx) => markDailyJob(tx, restaurant.locationId, owner.id, "losses_checked", tz));
    const after = await as(staff, (tx) => getTodayJobs(tx, restaurant.locationId, tz));
    expect(after[1]).toMatchObject({ key: "log_deliveries", how: "no_delivery" });
    expect(after[3]).toMatchObject({ key: "check_losses", how: "marked" });
    // Another restaurant's owner sees none of it.
    expect((await as(otherOwner, (tx) => getTodayJobs(tx, restaurant.locationId, tz))).every((job) => job.doneAt === null)).toBe(true);
    await as(staff, (tx) => unmarkDailyJob(tx, restaurant.locationId, "no_delivery", tz));
    expect((await as(staff, (tx) => getTodayJobs(tx, restaurant.locationId, tz)))[1].doneAt).toBeNull();
  });
});
