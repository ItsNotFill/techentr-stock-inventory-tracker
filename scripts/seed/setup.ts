import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../lib/db/schema";
import { experimentAssignments, type Variant } from "../../lib/db/schema";
import { UX_EXPERIMENT } from "../../lib/experiments/assignments";

/** Shared by the seed and the A/B participant script: connections, the seed password, users. */

export type SeedDb = PostgresJsDatabase<typeof schema>;

export const SEED_ENV_FILE = ".env.seed.local";

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}. See .env.example.`);
  return value;
}

/** The seed users' shared password from `.env.seed.local`; the first run creates the file. Never printed. */
export function seedPassword(): string {
  if (existsSync(SEED_ENV_FILE)) {
    const match = readFileSync(SEED_ENV_FILE, "utf8").match(/^SEED_USER_PASSWORD=(.+)$/m);
    if (match) return match[1].trim();
  }
  const password = randomBytes(12).toString("base64url");
  writeFileSync(
    SEED_ENV_FILE,
    `# Password of the seed users (see scripts/seed/data.ts). Not committed.\nSEED_USER_PASSWORD=${password}\n`,
    { mode: 0o600 },
  );
  console.log(`Created ${SEED_ENV_FILE} with a new password for the seed users.`);
  return password;
}

/** The admin connection (session pooler, as migrations use) and the Supabase admin client. */
export function connect(): { db: SeedDb; supabase: SupabaseClient; close: () => Promise<void> } {
  const pool = postgres(required("DATABASE_URL_MIGRATIONS"), { max: 1, onnotice: () => {} });
  const supabase = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db: drizzle(pool, { schema }), supabase, close: () => pool.end() };
}

/** The user with this e-mail, created when missing, with the seed password either way. Returns the id. */
export async function ensureSeedUser(db: SeedDb, supabase: SupabaseClient, email: string, password: string): Promise<string> {
  const [existing] = await db.execute<{ id: string }>(sql`select id from auth.users where lower(email) = ${email.toLowerCase()} limit 1`);
  if (existing?.id) {
    const { error } = await supabase.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (error) throw new Error(`Could not update ${email}: ${error.message}`);
    return existing.id;
  }
  const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`Could not create ${email}: ${error?.message}`);
  return data.user.id;
}

/** Fixes a user's version of the app in the UX experiment (DECISIONS.md 104). */
export async function fixVariant(db: SeedDb, userId: string, variant: Variant): Promise<void> {
  await db
    .insert(experimentAssignments)
    .values({ userId, experiment: UX_EXPERIMENT, variant, source: "override" })
    .onConflictDoUpdate({
      target: [experimentAssignments.userId, experimentAssignments.experiment],
      set: { variant, source: "override" },
    });
}
