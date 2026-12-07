CREATE TABLE "experiment_assignments" (
	"user_id" uuid NOT NULL,
	"experiment" text NOT NULL,
	"variant" text NOT NULL,
	"source" text DEFAULT 'random' NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "experiment_assignments_user_id_experiment_pk" PRIMARY KEY("user_id","experiment"),
	CONSTRAINT "experiment_assignments_variant" CHECK ("experiment_assignments"."variant" in ('A', 'B')),
	CONSTRAINT "experiment_assignments_source" CHECK ("experiment_assignments"."source" in ('random', 'override'))
);
--> statement-breakpoint
ALTER TABLE "experiment_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "experiment_assignments" ADD CONSTRAINT "experiment_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "experiment_assignments_select" ON "experiment_assignments" AS PERMISSIVE FOR SELECT TO "app_user" USING (user_id = public.current_user_id() or exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[])));--> statement-breakpoint
CREATE POLICY "experiment_assignments_insert" ON "experiment_assignments" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK ((user_id = public.current_user_id() and source = 'random') or exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[])));--> statement-breakpoint
CREATE POLICY "experiment_assignments_update_owner" ON "experiment_assignments" AS PERMISSIVE FOR UPDATE TO "app_user" USING (exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[]))) WITH CHECK (exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[])));--> statement-breakpoint
CREATE POLICY "experiment_assignments_delete_owner" ON "experiment_assignments" AS PERMISSIVE FOR DELETE TO "app_user" USING (exists (select 1 from public.memberships m where m.user_id = experiment_assignments.user_id and public.has_role(m.location_id, array['owner']::public.member_role[])));--> statement-breakpoint
-- Hand-written: Drizzle does not generate grants. A user inserts their own random
-- draw; owners set, change and reset the variants of their locations' people
-- (DECISIONS.md 101).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.experiment_assignments TO app_user;
