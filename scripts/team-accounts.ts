/**
 * Accounts for teammates to try the app: two restaurants, one per version of
 * the UX experiment, each with an owner, a manager and a staff member, and
 * each with its own copy of the pizzeria data. Separate organizations, so
 * the two restaurants never see each other's data, and they are not part of
 * the A/B test's results.
 *
 *   npm run team:accounts -- <password>
 *
 * All six accounts get the password given (one for all; not stored in the
 * repository). Safe to run again: it updates the same rows, resets the
 * password and never deletes anything.
 */
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { locations, memberships, organizations, type MemberRole, type Variant } from "../lib/db/schema";
import { AB_MISSING } from "./seed/ab-test";
import { seedRestaurant } from "./seed/restaurant";
import { connect, ensureSeedUser, fixVariant } from "./seed/setup";

config({ path: ".env.local", quiet: true });

const TIMEZONE = "Europe/Amsterdam";

export const TEAM_RESTAURANTS: {
  variant: Variant;
  organization: { id: string; name: string };
  location: { id: string; name: string };
}[] = [
  {
    variant: "A",
    organization: { id: "5eed0000-0000-4000-8000-00000000a001", name: "Team demo A" },
    location: { id: "5eed0000-0000-4000-8000-00000000a002", name: "Trattoria A" },
  },
  {
    variant: "B",
    organization: { id: "5eed0000-0000-4000-8000-00000000b001", name: "Team demo B" },
    location: { id: "5eed0000-0000-4000-8000-00000000b002", name: "Trattoria B" },
  },
];

const ROLES: MemberRole[] = ["owner", "manager", "staff"];

/** owner.a@team.example.com, staff.b@team.example.com, ... */
export function teamEmail(role: MemberRole, variant: Variant): string {
  return `${role}.${variant.toLowerCase()}@team.example.com`;
}

async function main() {
  const password = process.argv[2];
  if (!password || password.length < 6) {
    console.error("Give the password for the six accounts (at least 6 characters): npm run team:accounts -- <password>");
    process.exit(1);
  }
  const { db, supabase, close } = connect();
  try {
    for (const restaurant of TEAM_RESTAURANTS) {
      await db
        .insert(organizations)
        .values(restaurant.organization)
        .onConflictDoUpdate({ target: organizations.id, set: { name: restaurant.organization.name } });
      await db
        .insert(locations)
        .values({
          ...restaurant.location,
          orgId: restaurant.organization.id,
          timezone: TIMEZONE,
          posProvider: "demo",
          weeklySummaryEnabled: false,
          lowStockAlertsEnabled: false,
        })
        .onConflictDoUpdate({ target: locations.id, set: { name: restaurant.location.name } });

      const idByRole = new Map<MemberRole, string>();
      for (const role of ROLES) {
        const email = teamEmail(role, restaurant.variant);
        const userId = await ensureSeedUser(db, supabase, email, password);
        await db
          .insert(memberships)
          .values({ userId, locationId: restaurant.location.id, role })
          .onConflictDoUpdate({ target: [memberships.userId, memberships.locationId], set: { role } });
        await fixVariant(db, userId, restaurant.variant);
        idByRole.set(role, userId);
      }

      // The closing count's client id is unique across all locations: keep the one already there.
      const [count] = await db.execute<{ client_id: string }>(
        sql`select client_id from public.count_sessions where location_id = ${restaurant.location.id} order by started_at limit 1`,
      );
      await seedRestaurant(db, {
        locationId: restaurant.location.id,
        timezone: TIMEZONE,
        ownerId: idByRole.get("owner")!,
        managerId: idByRole.get("manager")!,
        staffId: idByRole.get("staff")!,
        countClientId: count?.client_id ?? randomUUID(),
        missing: AB_MISSING,
        log: (line) => console.log(`  ${line}`),
      });

      console.log(`\n${restaurant.location.name} (Version ${restaurant.variant}):`);
      for (const role of ROLES) console.log(`  ${role.padEnd(7)} ${teamEmail(role, restaurant.variant)}`);
      console.log("");
    }
    console.log("Done. All six accounts use the password you gave.");
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
