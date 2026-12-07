import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { and, eq, sql } from "drizzle-orm";
import { locations, memberships, organizations, type Variant } from "../../lib/db/schema";
import { seedRestaurant } from "./restaurant";
import { ensureSeedUser, fixVariant, type SeedDb } from "./setup";

/**
 * The A/B test's accounts (stage 8, DECISIONS.md 106). Each participant gets
 * their own restaurant with a fresh copy of the pizzeria data, so one
 * session never changes what the next person sees. All those restaurants
 * belong to one organization, "A/B test", owned by a researcher account that
 * reads the results of all of them together.
 */

export const AB_ORGANIZATION = { id: "5eed0000-0000-4000-8000-0000000000ab", name: "A/B test" };
export const AB_RESEARCHER_EMAIL = "ab-researcher@pizzeria-demo.example.com";
export const AB_TIMEZONE = "Europe/Amsterdam";
export const AB_DEFAULT_PARTICIPANTS: { name: string; variant: Variant }[] = [
  { name: "testA1", variant: "A" },
  { name: "testA2", variant: "A" },
  { name: "testB1", variant: "B" },
  { name: "testB2", variant: "B" },
];

/**
 * What is missing at each participant restaurant's closing count. House red
 * wine loses the most money (EUR 9.00), ahead of mozzarella (EUR 4.80) and
 * basil (EUR 3.00), so "find the biggest loss" has one clear answer that is
 * not the first ingredient anyone would guess.
 */
export const AB_MISSING: Record<string, string> = {
  "House red wine": "1500",
  Mozzarella: "600",
  Basil: "120",
  Parmesan: "100",
};

export const participantEmail = (name: string) => `${name}@pizzeria-demo.example.com`;

/** The organization and the researcher, who owns every test restaurant. Returns the researcher's id. */
export async function ensureAbOrganization(db: SeedDb, supabase: SupabaseClient, password: string): Promise<string> {
  await db
    .insert(organizations)
    .values(AB_ORGANIZATION)
    .onConflictDoUpdate({ target: organizations.id, set: { name: AB_ORGANIZATION.name } });
  return ensureSeedUser(db, supabase, AB_RESEARCHER_EMAIL, password);
}

/**
 * One participant: account (manager of their own restaurant, so they can do
 * all four tasks), fixed variant, restaurant "Test <name>" with the pizzeria
 * data, and the researcher as its owner. Safe to run again.
 */
export async function ensureParticipant(
  db: SeedDb,
  supabase: SupabaseClient,
  password: string,
  researcherId: string,
  participant: { name: string; variant: Variant | null },
  log: (line: string) => void = () => {},
): Promise<{ email: string; locationId: string }> {
  const email = participantEmail(participant.name);
  const userId = await ensureSeedUser(db, supabase, email, password);
  // No variant: the app draws A or B at random on first login, as for real users.
  if (participant.variant) await fixVariant(db, userId, participant.variant);
  await fixVariant(db, researcherId, "A");

  const locationName = `Test ${participant.name}`;
  const [existing] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.orgId, AB_ORGANIZATION.id), eq(locations.name, locationName)));
  const locationId =
    existing?.id ??
    (
      await db
        .insert(locations)
        .values({ orgId: AB_ORGANIZATION.id, name: locationName, timezone: AB_TIMEZONE, posProvider: "demo", weeklySummaryEnabled: false, lowStockAlertsEnabled: false })
        .returning({ id: locations.id })
    )[0].id;
  for (const [memberId, role] of [
    [researcherId, "owner"],
    [userId, "manager"],
  ] as const) {
    await db
      .insert(memberships)
      .values({ userId: memberId, locationId, role })
      .onConflictDoUpdate({ target: [memberships.userId, memberships.locationId], set: { role } });
  }

  // The closing count's client id is unique across all locations: keep one per restaurant.
  const [count] = await db.execute<{ client_id: string }>(
    sql`select client_id from public.count_sessions where location_id = ${locationId} order by started_at limit 1`,
  );
  await seedRestaurant(db, {
    locationId,
    timezone: AB_TIMEZONE,
    ownerId: researcherId,
    managerId: researcherId,
    staffId: userId,
    countClientId: count?.client_id ?? randomUUID(),
    missing: AB_MISSING,
    log: (line) => log(`  ${line}`),
  });
  const version = participant.variant
    ? `Version ${participant.variant}`
    : "version drawn at random on first login";
  log(`Participant: ${email} (${version}), restaurant "${locationName}"`);
  return { email, locationId };
}

/**
 * The next free name: testA3 after testA1 and testA2; testP<n> for a
 * participant whose version is drawn at random.
 */
export async function nextParticipantName(db: SeedDb, variant: Variant | null): Promise<string> {
  const prefix = `test${variant ?? "P"}`;
  const rows = await db.execute<{ email: string }>(
    sql`select email from auth.users where lower(email) like ${`${prefix.toLowerCase()}%@pizzeria-demo.example.com`}`,
  );
  const numbers = rows
    .map((row) => new RegExp(`^${prefix}(\\d+)@`, "i").exec(row.email)?.[1])
    .filter((n): n is string => Boolean(n))
    .map(Number);
  return `${prefix}${Math.max(0, ...numbers) + 1}`;
}
