/**
 * A fresh A/B test participant: a new account on the given version with their
 * own copy of the pizzeria (DECISIONS.md 106). One per person: never reuse an
 * account, so every session starts from the same data.
 *
 *   npm run ab:participant -- A
 *   npm run ab:participant -- B
 *
 * Prints the new e-mail address. The password is the seed password in
 * `.env.seed.local` (never printed).
 */
import { config } from "dotenv";
import { ensureAbOrganization, ensureParticipant, nextParticipantName } from "./seed/ab-test";
import { connect, SEED_ENV_FILE, seedPassword } from "./seed/setup";

config({ path: ".env.local", quiet: true });

async function main() {
  const variant = process.argv[2]?.toUpperCase();
  if (variant !== "A" && variant !== "B") {
    console.error("Say which version: npm run ab:participant -- A   (or B)");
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
