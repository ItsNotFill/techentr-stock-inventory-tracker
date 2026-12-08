/**
 * Accounts for teammates to try the app (stage 9): two restaurants, one per
 * version of the UX experiment, each with an owner, a manager and three
 * staff members, and each with its own pizzeria and three weeks of history
 * (scripts/seed/team-history.ts). Separate organizations, so the two never
 * see each other's data, and they are not part of the A/B test's results.
 *
 *   npm run team:accounts -- <password>           create or update everything
 *   npm run team:accounts -- <password> --reset   start both restaurants afresh
 *
 * All ten accounts get the password given (one for all; not stored in the
 * repository). Safe to run again: it updates the same rows and resets the
 * password. The ledger cannot be undone, so --reset gives the accounts a new
 * copy of each restaurant and renames the old one "(old)"; nothing is deleted.
 */
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  locations,
  memberships,
  organizations,
  type MemberRole,
  type Variant,
} from "../lib/db/schema";
import { AB_MISSING } from "./seed/ab-test";
import { seedRestaurant } from "./seed/restaurant";
import { connect, ensureSeedUser, fixVariant, type SeedDb } from "./seed/setup";
import { seedTeamHistory } from "./seed/team-history";

config({ path: ".env.local", quiet: true });

const TIMEZONE = "Europe/Amsterdam";

export const TEAM_RESTAURANTS: {
  variant: Variant;
  organization: { id: string; name: string };
  /** The first copy's id; a reset makes a new one. */
  location: { id: string; name: string };
}[] = [
  {
    variant: "A",
    organization: {
      id: "5eed0000-0000-4000-8000-00000000a001",
      name: "Team demo A",
    },
    location: {
      id: "5eed0000-0000-4000-8000-00000000a002",
      name: "Trattoria A",
    },
  },
  {
    variant: "B",
    organization: {
      id: "5eed0000-0000-4000-8000-00000000b001",
      name: "Team demo B",
    },
    location: {
      id: "5eed0000-0000-4000-8000-00000000b002",
      name: "Trattoria B",
    },
  },
];

/** The people of one restaurant: login name before ".a@" / ".b@", and role. */
export const TEAM_PEOPLE: { login: string; role: MemberRole }[] = [
  { login: "owner", role: "owner" },
  { login: "manager", role: "manager" },
  { login: "staff", role: "staff" },
  { login: "staff2", role: "staff" },
  { login: "staff3", role: "staff" },
];

/** owner.a@team.example.com, staff2.b@team.example.com, ... */
export function teamEmail(login: string, variant: Variant): string {
  return `${login}.${variant.toLowerCase()}@team.example.com`;
}

/** The restaurant's current copy, or a new one (first run, or --reset). */
async function currentLocation(
  db: SeedDb,
  restaurant: (typeof TEAM_RESTAURANTS)[number],
  reset: boolean,
): Promise<string> {
  const [current] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(
      and(
        eq(locations.orgId, restaurant.organization.id),
        eq(locations.name, restaurant.location.name),
      ),
    );
  const settings = {
    timezone: TIMEZONE,
    posProvider: "demo",
    weeklySummaryEnabled: false,
    lowStockAlertsEnabled: false,
  };
  if (!current) {
    const [created] = await db
      .insert(locations)
      .values({
        id: restaurant.location.id,
        orgId: restaurant.organization.id,
        name: restaurant.location.name,
        ...settings,
      })
      .onConflictDoUpdate({
        target: locations.id,
        set: { name: restaurant.location.name },
      })
      .returning({ id: locations.id });
    return created.id;
  }
  if (!reset) return current.id;
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  await db
    .update(locations)
    .set({ name: `${restaurant.location.name} (old ${stamp})` })
    .where(eq(locations.id, current.id));
  const [created] = await db
    .insert(locations)
    .values({
      orgId: restaurant.organization.id,
      name: restaurant.location.name,
      ...settings,
    })
    .returning({ id: locations.id });
  return created.id;
}

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes("--reset");
  const password = args.find((arg) => !arg.startsWith("--"));
  if (!password || password.length < 6) {
    console.error(
      "Give the password for the accounts (at least 6 characters): npm run team:accounts -- <password> [--reset]",
    );
    process.exit(1);
  }
  const { db, supabase, close } = connect();
  try {
    for (const restaurant of TEAM_RESTAURANTS) {
      await db
        .insert(organizations)
        .values(restaurant.organization)
        .onConflictDoUpdate({
          target: organizations.id,
          set: { name: restaurant.organization.name },
        });
      const locationId = await currentLocation(db, restaurant, reset);

      const people: { login: string; role: MemberRole; userId: string }[] = [];
      for (const person of TEAM_PEOPLE) {
        const userId = await ensureSeedUser(
          db,
          supabase,
          teamEmail(person.login, restaurant.variant),
          password,
        );
        await fixVariant(db, userId, restaurant.variant);
        people.push({ ...person, userId });
      }
      // The team works in the current copy only (after a reset, the old copy keeps its history but loses its team).
      const userIds = people.map((person) => person.userId);
      const orgLocations = await db
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.orgId, restaurant.organization.id));
      const others = orgLocations
        .map((row) => row.id)
        .filter((id) => id !== locationId);
      if (others.length > 0) {
        await db
          .update(memberships)
          .set({ locationId })
          .where(
            and(
              inArray(memberships.userId, userIds),
              inArray(memberships.locationId, others),
              sql`not exists (
            select 1 from public.memberships m where m.user_id = ${memberships.userId} and m.location_id = ${locationId})`,
            ),
          );
      }
      for (const person of people) {
        await db
          .insert(memberships)
          .values({ userId: person.userId, locationId, role: person.role })
          .onConflictDoUpdate({
            target: [memberships.userId, memberships.locationId],
            set: { role: person.role },
          });
      }

      const byLogin = new Map(
        people.map((person) => [person.login, person.userId]),
      );
      // The closing count's client id is unique across all locations: keep the one already there.
      const [count] = await db.execute<{ client_id: string }>(
        sql`select client_id from public.count_sessions where location_id = ${locationId} order by started_at limit 1`,
      );
      console.log(
        `${restaurant.location.name} (Version ${restaurant.variant}):`,
      );
      const log = (line: string) => console.log(`  ${line}`);
      await seedRestaurant(db, {
        locationId,
        timezone: TIMEZONE,
        ownerId: byLogin.get("owner")!,
        managerId: byLogin.get("manager")!,
        staffId: byLogin.get("staff")!,
        countClientId: count?.client_id ?? randomUUID(),
        missing: AB_MISSING,
        log,
      });
      await seedTeamHistory(db, {
        locationId,
        timezone: TIMEZONE,
        ownerId: byLogin.get("owner")!,
        managerId: byLogin.get("manager")!,
        staffIds: [
          byLogin.get("staff")!,
          byLogin.get("staff2")!,
          byLogin.get("staff3")!,
        ],
        seedKey: restaurant.location.name,
        log,
      });
      for (const person of people)
        console.log(
          `  ${person.role.padEnd(7)} ${teamEmail(person.login, restaurant.variant)}`,
        );
      console.log("");
    }
    console.log("Done. All accounts use the password you gave.");
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error ? (error.stack ?? error.message) : error,
  );
  process.exit(1);
});
