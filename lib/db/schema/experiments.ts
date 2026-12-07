import { sql } from "drizzle-orm";
import { check, pgPolicy, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";
import { timestamptz } from "./columns";
import { appUser } from "./roles";

// The A/B test of the UX (stage 8, DECISIONS.md 100 and 101).

/**
 * True when the signed-in user owns a location the row's user belongs to.
 * memberships is itself under RLS, and an owner is a member of their own
 * location, so the subquery sees exactly the rows it needs.
 */
const ownerOfRowUser = sql.raw(
  "exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[]))",
);
const self = sql.raw("user_id = public.current_user_id()");

/**
 * Which version of the app a user sees, per experiment. Per user, not per
 * location: someone in two restaurants sees one version. A user's first visit
 * to the signed-in app draws A or B at random and inserts the row; an owner may
 * set or reset (delete) the variant of anyone in their locations.
 */
export const experimentAssignments = pgTable(
  "experiment_assignments",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    experiment: text("experiment").notNull(),
    variant: text("variant").$type<Variant>().notNull(),
    /** "random" when drawn on first visit, "override" when an owner or the seed script set it. */
    source: text("source").$type<AssignmentSource>().notNull().default("random"),
    assignedAt: timestamptz("assigned_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.experiment] }),
    check("experiment_assignments_variant", sql`${t.variant} in ('A', 'B')`),
    check("experiment_assignments_source", sql`${t.source} in ('random', 'override')`),
    pgPolicy("experiment_assignments_select", {
      for: "select",
      to: appUser,
      using: sql`${self} or ${ownerOfRowUser}`,
    }),
    pgPolicy("experiment_assignments_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`(${self} and source = 'random') or ${ownerOfRowUser}`,
    }),
    pgPolicy("experiment_assignments_update_owner", {
      for: "update",
      to: appUser,
      using: ownerOfRowUser,
      withCheck: ownerOfRowUser,
    }),
    pgPolicy("experiment_assignments_delete_owner", { for: "delete", to: appUser, using: ownerOfRowUser }),
  ],
);

export type Variant = "A" | "B";
export type AssignmentSource = "random" | "override";
export type ExperimentAssignment = typeof experimentAssignments.$inferSelect;
