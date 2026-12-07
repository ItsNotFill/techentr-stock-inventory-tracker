/**
 * Seeds the pizzeria example from SPEC.md. Safe to run again: it updates the
 * same rows (fixed ids, names and labels) and never deletes anything.
 *
 *   npm run db:seed
 *
 * Stage 1 (v1): organization, location, three test users, ingredients, pack sizes.
 * Stage 2 (v2): the menu with a confirmed recipe for every item.
 * Stage 3 (v3): opening stock and a delivery as ledger movements, and the
 *               worked example's day of sales imported from a sample CSV.
 * Stage 4 (v4): the dropped tray (waste) and the closing count, submitted by
 *               staff and approved by the manager: mozzarella -500 g, -EUR 4.00.
 * Stage 8:      the demo users fixed to Version A, and the A/B test accounts:
 *               a researcher and testA1, testA2, testB1, testB2, each with their
 *               own copy of the pizzeria (scripts/seed/ab-test.ts).
 *
 * The ledger is append-only, so stock is seeded once: when a restaurant
 * already has movements, that part is skipped. Sales are imported through the
 * same code as the import screen, which skips orders that are already there.
 *
 * The seed users share one password. It is read from SEED_USER_PASSWORD
 * in `.env.seed.local` (git-ignored); the first run creates that file with a
 * random password. Open the file to see it. It is never printed.
 */
import { config } from "dotenv";
import { locations, memberships, organizations } from "../lib/db/schema";
import { AB_DEFAULT_PARTICIPANTS, AB_RESEARCHER_EMAIL, ensureAbOrganization, ensureParticipant } from "./seed/ab-test";
import { SEED_DAY, SEED_LOCATION, SEED_ORGANIZATION, SEED_USERS } from "./seed/data";
import { seedRestaurant } from "./seed/restaurant";
import { connect, ensureSeedUser, fixVariant, SEED_ENV_FILE, seedPassword } from "./seed/setup";

config({ path: ".env.local", quiet: true });

async function main() {
  // The seed needs a session, so it uses the session pooler like migrations do.
  const { db, supabase, close } = connect();

  try {
    // 1. Organization and location
    await db
      .insert(organizations)
      .values(SEED_ORGANIZATION)
      .onConflictDoUpdate({ target: organizations.id, set: { name: SEED_ORGANIZATION.name } });
    await db
      .insert(locations)
      .values({ ...SEED_LOCATION, orgId: SEED_ORGANIZATION.id })
      .onConflictDoUpdate({
        target: locations.id,
        set: { name: SEED_LOCATION.name, timezone: SEED_LOCATION.timezone, posProvider: SEED_LOCATION.posProvider },
      });
    console.log(`Restaurant: ${SEED_LOCATION.name}`);

    // 2. Test users and their roles
    const password = seedPassword();
    const userIdByRole = new Map<string, string>();
    for (const user of SEED_USERS) {
      const userId = await ensureSeedUser(db, supabase, user.email, password);
      await db
        .insert(memberships)
        .values({ userId, locationId: SEED_LOCATION.id, role: user.role })
        .onConflictDoUpdate({ target: [memberships.userId, memberships.locationId], set: { role: user.role } });
      // The demo accounts show the usual app (Version A) in the UX experiment, so
      // demos and the screenshot spec do not depend on a random draw (DECISIONS.md 104).
      await fixVariant(db, userId, "A");
      userIdByRole.set(user.role, userId);
      console.log(`User: ${user.email} (${user.role})`);
    }

    // 3 to 7. Ingredients, menu, stock, the sample day of sales, waste and the
    //    approved closing count (scripts/seed/restaurant.ts).
    const ownerId = userIdByRole.get("owner");
    if (!ownerId) throw new Error("The seed owner is missing");
    await seedRestaurant(db, {
      locationId: SEED_LOCATION.id,
      timezone: SEED_LOCATION.timezone,
      ownerId,
      managerId: userIdByRole.get("manager")!,
      staffId: userIdByRole.get("staff")!,
      countClientId: SEED_DAY.closingCount.clientId,
      counted: SEED_DAY.closingCount.counted,
      log: console.log,
    });

    // 8. The A/B test accounts (stage 8, DECISIONS.md 106).
    const researcherId = await ensureAbOrganization(db, supabase, password);
    console.log(`\nA/B test researcher: ${AB_RESEARCHER_EMAIL} (owns every test restaurant, reads the results)`);
    for (const participant of AB_DEFAULT_PARTICIPANTS) {
      await ensureParticipant(db, supabase, password, researcherId, participant, console.log);
    }

    console.log(`\nDone. Log in as one of the users above; the password is in ${SEED_ENV_FILE}.`);
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
