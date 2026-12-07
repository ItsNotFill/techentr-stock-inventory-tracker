import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createRestaurantForUser } from "@/lib/auth/bootstrap";
import type { Database } from "@/lib/db/rls";
import * as schema from "@/lib/db/schema";
import type { MemberRole, Variant } from "@/lib/db/schema";
import { UX_EXPERIMENT } from "@/lib/experiments/assignments";

/** Integration tests need the database and the Supabase secret key. */
export const hasDatabase = Boolean(
  process.env.DATABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY,
);

export type TestDb = { db: Database; close: () => Promise<void> };

/** An admin (RLS-bypassing) connection for arranging and cleaning up test data. */
export function createTestDb(): TestDb {
  const pool = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2, onnotice: () => {} });
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

function supabaseAdmin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type TestUser = { id: string; email: string; password: string };

/**
 * Creates a confirmed Supabase Auth user with a throwaway address. No e-mail is sent.
 * The user is fixed to Version A of the UX experiment unless `variant` says otherwise
 * (null: no assignment, so the first visit draws at random), so tests written for the
 * usual app never land in Version B by chance (DECISIONS.md 104).
 */
export async function createTestUser(label: string, options: { variant?: Variant | null } = {}): Promise<TestUser> {
  const email = `test-${label}-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await supabaseAdmin().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new Error(`Could not create test user: ${error?.message}`);
  }
  const variant = options.variant === undefined ? "A" : options.variant;
  if (variant) await fixTestVariant(data.user.id, variant);
  return { id: data.user.id, email, password };
}

/** Sets a user's UX variant through the admin connection (bypasses RLS). Tests and specs only. */
export async function fixTestVariant(userId: string, variant: Variant): Promise<void> {
  const testDb = createTestDb();
  try {
    await testDb.db
      .insert(schema.experimentAssignments)
      .values({ userId, experiment: UX_EXPERIMENT, variant, source: "override" })
      .onConflictDoUpdate({
        target: [schema.experimentAssignments.userId, schema.experimentAssignments.experiment],
        set: { variant, source: "override" },
      });
  } finally {
    await testDb.close();
  }
}

export async function deleteTestUser(user: Pick<TestUser, "id"> | undefined): Promise<void> {
  if (!user) return;
  await supabaseAdmin().auth.admin.deleteUser(user.id);
}

export type TestRestaurant = { organizationId: string; locationId: string };

/** A restaurant owned by `owner`, made the same way the sign-up bootstrap makes one. */
export async function createTestRestaurant(db: Database, owner: TestUser, name: string): Promise<TestRestaurant> {
  const result = await createRestaurantForUser(db, {
    userId: owner.id,
    restaurantName: `${name} ${randomUUID().slice(0, 8)}`,
    timezone: "Europe/Amsterdam",
  });
  if (!result.created || !result.organizationId) {
    throw new Error("Test user already had a restaurant");
  }
  return { organizationId: result.organizationId, locationId: result.locationId };
}

export async function addTestMember(db: Database, restaurant: TestRestaurant, user: TestUser, role: MemberRole) {
  await db.insert(schema.memberships).values({ userId: user.id, locationId: restaurant.locationId, role });
}

/**
 * Removes throwaway restaurants and everything stored under them, ledger
 * included. Admin connection only. This is the one place outside
 * undo_sales_import() that deletes stock movements: it sets the
 * transaction-local switch the delete trigger looks for (DECISIONS.md 59).
 * Never call it with a real restaurant.
 */
export async function deleteRestaurantData(db: Database, locationIds: string[], organizationIds: string[]) {
  if (locationIds.length === 0) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.allow_movement_delete', 'on', true)`);
    // Children first: several keys are RESTRICT and would stop the cascade from the location.
    await tx.delete(schema.stockMovements).where(inArray(schema.stockMovements.locationId, locationIds));
    await tx.delete(schema.salesImports).where(inArray(schema.salesImports.locationId, locationIds));
    // Purchase orders point at deliveries, and ingredients at suppliers (both RESTRICT).
    await tx.delete(schema.purchaseOrders).where(inArray(schema.purchaseOrders.locationId, locationIds));
    await tx.update(schema.ingredients).set({ supplierId: null }).where(inArray(schema.ingredients.locationId, locationIds));
    await tx.delete(schema.deliveries).where(inArray(schema.deliveries.locationId, locationIds));
    await tx.delete(schema.menuItems).where(inArray(schema.menuItems.locationId, locationIds));
    await tx.delete(schema.locations).where(inArray(schema.locations.id, locationIds));
    if (organizationIds.length > 0) {
      await tx.delete(schema.organizations).where(inArray(schema.organizations.id, organizationIds));
    }
  });
}

/** Removes test restaurants and everything stored under them. */
export async function deleteTestRestaurants(db: Database, restaurants: (TestRestaurant | undefined)[]) {
  const existing = restaurants.filter((r): r is TestRestaurant => Boolean(r));
  await deleteRestaurantData(
    db,
    existing.map((r) => r.locationId),
    existing.map((r) => r.organizationId),
  );
}
