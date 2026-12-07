import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsUser } from "@/lib/db/rls";
import { experimentAssignments } from "@/lib/db/schema";
import {
  drawVariant,
  ExperimentError,
  findVariant,
  getOrAssignVariant,
  listAssignments,
  resetVariant,
  setVariant,
  UX_EXPERIMENT,
} from "@/lib/experiments";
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

describe("drawing a variant", () => {
  it("draws both A and B, about half each", () => {
    const draws = Array.from({ length: 2000 }, drawVariant);
    const a = draws.filter((v) => v === "A").length;
    expect(new Set(draws)).toEqual(new Set(["A", "B"]));
    // 2000 fair coin flips land between 870 and 1130 heads far beyond six sigma.
    expect(a).toBeGreaterThan(870);
    expect(a).toBeLessThan(1130);
  });
});

/** Variant assignment and its RLS (stage 8, DECISIONS.md 101), against the real database. */
describe.skipIf(!hasDatabase)("experiment assignments", () => {
  let testDb: TestDb;
  let owner: TestUser;
  let staff: TestUser;
  let otherOwner: TestUser;
  let restaurant: TestRestaurant;
  let otherRestaurant: TestRestaurant;

  const as = <T>(user: TestUser, fn: Parameters<typeof runAsUser<T>>[2]) => runAsUser(testDb.db, user.id, fn);

  beforeAll(async () => {
    testDb = createTestDb();
    [owner, staff, otherOwner] = await Promise.all([
      createTestUser("exp-owner", { variant: null }),
      createTestUser("exp-staff", { variant: null }),
      createTestUser("exp-other", { variant: null }),
    ]);
    restaurant = await createTestRestaurant(testDb.db, owner, "Experiment One");
    otherRestaurant = await createTestRestaurant(testDb.db, otherOwner, "Experiment Other");
    await addTestMember(testDb.db, restaurant, staff, "staff");
  });

  afterAll(async () => {
    await deleteTestRestaurants(testDb.db, [restaurant, otherRestaurant]);
    // Deleting the users cascades to their assignments.
    await Promise.all([owner, staff, otherOwner].map(deleteTestUser));
    await testDb.close();
  });

  it("draws once on the first visit and keeps that variant", async () => {
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBeNull();
    expect(await as(staff, (tx) => getOrAssignVariant(tx, staff.id, UX_EXPERIMENT, () => "B"))).toBe("B");
    // A later draw would say A; the kept variant wins.
    expect(await as(staff, (tx) => getOrAssignVariant(tx, staff.id, UX_EXPERIMENT, () => "A"))).toBe("B");
    const [row] = await testDb.db.select().from(experimentAssignments).where(eqUser(staff.id));
    expect(row).toMatchObject({ experiment: UX_EXPERIMENT, variant: "B", source: "random" });
  });

  it("gives two tabs opening at once the same variant", async () => {
    const draws: ("A" | "B")[] = ["A", "B"];
    const results = await Promise.all(
      draws.map((variant) => as(owner, (tx) => getOrAssignVariant(tx, owner.id, UX_EXPERIMENT, () => variant))),
    );
    expect(results[0]).toBe(results[1]);
  });

  it("does not let staff change their own variant or see anyone else's", async () => {
    await expect(as(staff, (tx) => setVariant(tx, staff.id, "A"))).rejects.toBeInstanceOf(ExperimentError);
    expect(await as(staff, (tx) => findVariant(tx, owner.id))).toBeNull();
    expect(await as(staff, (tx) => resetVariant(tx, staff.id))).toBe(false);
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBe("B");
  });

  it("lets an owner set and reset the variant of their own people", async () => {
    await as(owner, (tx) => setVariant(tx, staff.id, "A"));
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBe("A");
    const [row] = await testDb.db.select().from(experimentAssignments).where(eqUser(staff.id));
    expect(row.source).toBe("override");

    expect(await as(owner, (tx) => resetVariant(tx, staff.id))).toBe(true);
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBeNull();
    // The next visit draws again.
    expect(await as(staff, (tx) => getOrAssignVariant(tx, staff.id, UX_EXPERIMENT, () => "B"))).toBe("B");

    // Setting someone who has no row yet inserts one.
    await as(owner, (tx) => resetVariant(tx, staff.id));
    await as(owner, (tx) => setVariant(tx, staff.id, "B"));
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBe("B");
  });

  it("lists the assignments an owner may see, and only their own for staff", async () => {
    const ids = [owner.id, staff.id, otherOwner.id];
    const forOwner = await as(owner, (tx) => listAssignments(tx, ids));
    expect(forOwner.map((row) => row.userId).sort()).toEqual([owner.id, staff.id].sort());
    expect(forOwner.find((row) => row.userId === staff.id)).toMatchObject({ variant: "B", source: "override" });
    const forStaff = await as(staff, (tx) => listAssignments(tx, ids));
    expect(forStaff.map((row) => row.userId)).toEqual([staff.id]);
  });

  it("keeps another restaurant's owner out", async () => {
    expect(await as(otherOwner, (tx) => listAssignments(tx, [staff.id]))).toEqual([]);
    expect(await as(otherOwner, (tx) => findVariant(tx, staff.id))).toBeNull();
    await expect(as(otherOwner, (tx) => setVariant(tx, staff.id, "A"))).rejects.toBeInstanceOf(ExperimentError);
    expect(await as(otherOwner, (tx) => resetVariant(tx, staff.id))).toBe(false);
    expect(await as(staff, (tx) => findVariant(tx, staff.id))).toBe("B");
  });
});

function eqUser(userId: string) {
  return eq(experimentAssignments.userId, userId);
}
