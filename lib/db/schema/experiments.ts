import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, numeric, pgPolicy, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";
import { timestamptz } from "./columns";
import { appUser } from "./roles";
import { locations } from "./tenancy";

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

export const UX_EVENTS = ["screen_view", "task_started", "task_completed", "task_error", "task_abandoned", "step_viewed"] as const;
export type UxEvent = (typeof UX_EVENTS)[number];
export const UX_TASKS = ["import_sales", "log_delivery", "count_stock", "find_top_loss"] as const;
export type UxTask = (typeof UX_TASKS)[number];

const inList = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");
const ownRowInOwnLocation = sql.raw("user_id = public.current_user_id() and public.is_member(location_id)");
const ownerOfLocation = sql.raw("public.has_role(location_id, array['owner']::public.member_role[])");

/**
 * What testers do in the app, for the A/B results (DECISIONS.md 105). Written
 * by the signed-in user through a Server Action that sets the variant on the
 * server; read only by owners of the location (Reports → Experiment). `meta`
 * holds step numbers, error codes and the like, never personal data.
 */
export const uxEvents = pgTable(
  "ux_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    experiment: text("experiment").notNull(),
    variant: text("variant").$type<Variant>().notNull(),
    event: text("event").$type<UxEvent>().notNull(),
    task: text("task").$type<UxTask>(),
    screen: text("screen"),
    meta: jsonb("meta").$type<Record<string, string | number | boolean>>().notNull().default({}),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ux_events_location_experiment_created_idx").on(t.locationId, t.experiment, t.createdAt),
    index("ux_events_user_task_created_idx").on(t.userId, t.task, t.createdAt),
    check("ux_events_variant", sql`${t.variant} in ('A', 'B')`),
    check("ux_events_event", sql.raw(`event in (${inList(UX_EVENTS)})`)),
    check("ux_events_task", sql.raw(`task is null or task in (${inList(UX_TASKS)})`)),
    pgPolicy("ux_events_select_owner", { for: "select", to: appUser, using: sql`${ownRowInOwnLocation} or ${ownerOfLocation}` }),
    pgPolicy("ux_events_insert_own", { for: "insert", to: appUser, withCheck: ownRowInOwnLocation }),
  ],
);

/**
 * System Usability Scale answers after a test session (DECISIONS.md 105): ten
 * answers from 1 (strongly disagree) to 5 (strongly agree) and the 0-100
 * score worked out from them. One per user and experiment; answering again
 * replaces it.
 */
export const susResponses = pgTable(
  "sus_responses",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    experiment: text("experiment").notNull(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    variant: text("variant").$type<Variant>().notNull(),
    answers: integer("answers").array().notNull(),
    score: numeric("score", { precision: 5, scale: 1 }).notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.experiment] }),
    index("sus_responses_location_experiment_idx").on(t.locationId, t.experiment),
    check("sus_responses_variant", sql`${t.variant} in ('A', 'B')`),
    check(
      "sus_responses_answers",
      sql`array_length(${t.answers}, 1) = 10 and 1 <= all(${t.answers}) and 5 >= all(${t.answers})`,
    ),
    check("sus_responses_score", sql`${t.score} between 0 and 100`),
    pgPolicy("sus_responses_select", { for: "select", to: appUser, using: sql`${ownRowInOwnLocation} or ${ownerOfLocation}` }),
    pgPolicy("sus_responses_insert_own", { for: "insert", to: appUser, withCheck: ownRowInOwnLocation }),
    pgPolicy("sus_responses_update_own", { for: "update", to: appUser, using: ownRowInOwnLocation, withCheck: ownRowInOwnLocation }),
  ],
);

export const DAILY_JOBS = ["no_delivery", "losses_checked"] as const;
export type DailyJob = (typeof DAILY_JOBS)[number];

/**
 * Version B's Today checklist (DECISIONS.md 105): the two jobs that leave no
 * other trace in the data, "No delivery today" and "Losses checked", marked
 * for one local day of a location. Members mark and unmark them.
 */
export const dailyJobMarks = pgTable(
  "daily_job_marks",
  {
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    /** The location's local day. */
    day: date("day").notNull(),
    job: text("job").$type<DailyJob>().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.locationId, t.day, t.job] }),
    check("daily_job_marks_job", sql.raw(`job in (${inList(DAILY_JOBS)})`)),
    pgPolicy("daily_job_marks_select_member", { for: "select", to: appUser, using: sql.raw("public.is_member(location_id)") }),
    pgPolicy("daily_job_marks_insert_member", { for: "insert", to: appUser, withCheck: ownRowInOwnLocation }),
    pgPolicy("daily_job_marks_delete_member", { for: "delete", to: appUser, using: sql.raw("public.is_member(location_id)") }),
  ],
);

export type Variant = "A" | "B";
export type AssignmentSource = "random" | "override";
export type ExperimentAssignment = typeof experimentAssignments.$inferSelect;
