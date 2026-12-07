/**
 * A fresh A/B test participant: a new account with their own copy of the
 * pizzeria (DECISIONS.md 106). One per person: never reuse an account, so
 * every session starts from the same data.
 *
 *   npm run ab:participant -- random   the app draws A or B on first login (the real test)
 *   npm run ab:participant -- A        fixed to Version A (a dry run of one version)
 *   npm run ab:participant -- B        fixed to Version B
 *
 * Prints the new e-mail address. The password is the seed password in
 * `.env.seed.local` (never printed).
 */
import { config } from "dotenv";
import type { Variant } from "../lib/db/schema";
import { ensureAbOrganization, ensureParticipant, nextParticipantName } from "./seed/ab-test";
import { connect, SEED_ENV_FILE, seedPassword } from "./seed/setup";

config({ path: ".env.local", quiet: true });

function parseVersion(arg: string | undefined): Variant | null | undefined {
  const value = arg?.toUpperCase();
  if (value === "A" || value === "B") return value;
  if (value === "RANDOM") return null;
  return undefined;
}

async function main() {
  const variant = parseVersion(process.argv[2]);
  if (variant === undefined) {
    console.error("Say which version: npm run ab:participant -- random   (or A, or B)");
    process.exit(1);
  }
  const { db, supabase, close } = connect();
  try {
    const password = seedPassword();
    const researcherId = await ensureAbOrganization(db, supabase, password);
    const name = await nextParticipantName(db, variant);
    const { email } = await ensureParticipant(db, supabase, password, researcherId, { name, variant }, console.log);
    console.log(`\nLog in as ${email}; the password is in ${SEED_ENV_FILE}.`);
  } finally {
    await close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
