CREATE TABLE "daily_job_marks" (
	"location_id" uuid NOT NULL,
	"day" date NOT NULL,
	"job" text NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_job_marks_location_id_day_job_pk" PRIMARY KEY("location_id","day","job"),
	CONSTRAINT "daily_job_marks_job" CHECK (job in ('no_delivery', 'losses_checked'))
);
--> statement-breakpoint
ALTER TABLE "daily_job_marks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sus_responses" (
	"user_id" uuid NOT NULL,
	"experiment" text NOT NULL,
	"location_id" uuid NOT NULL,
	"variant" text NOT NULL,
	"answers" integer[] NOT NULL,
	"score" numeric(5, 1) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sus_responses_user_id_experiment_pk" PRIMARY KEY("user_id","experiment"),
	CONSTRAINT "sus_responses_variant" CHECK ("sus_responses"."variant" in ('A', 'B')),
	CONSTRAINT "sus_responses_answers" CHECK (array_length("sus_responses"."answers", 1) = 10 and 1 <= all("sus_responses"."answers") and 5 >= all("sus_responses"."answers")),
	CONSTRAINT "sus_responses_score" CHECK ("sus_responses"."score" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "sus_responses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ux_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"experiment" text NOT NULL,
	"variant" text NOT NULL,
	"event" text NOT NULL,
	"task" text,
	"screen" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ux_events_variant" CHECK ("ux_events"."variant" in ('A', 'B')),
	CONSTRAINT "ux_events_event" CHECK (event in ('screen_view', 'task_started', 'task_completed', 'task_error', 'task_abandoned', 'step_viewed')),
	CONSTRAINT "ux_events_task" CHECK (task is null or task in ('import_sales', 'log_delivery', 'count_stock', 'find_top_loss'))
);
--> statement-breakpoint
ALTER TABLE "ux_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "daily_job_marks" ADD CONSTRAINT "daily_job_marks_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_job_marks" ADD CONSTRAINT "daily_job_marks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sus_responses" ADD CONSTRAINT "sus_responses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sus_responses" ADD CONSTRAINT "sus_responses_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ux_events" ADD CONSTRAINT "ux_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ux_events" ADD CONSTRAINT "ux_events_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sus_responses_location_experiment_idx" ON "sus_responses" USING btree ("location_id","experiment");--> statement-breakpoint
CREATE INDEX "ux_events_location_experiment_created_idx" ON "ux_events" USING btree ("location_id","experiment","created_at");--> statement-breakpoint
CREATE INDEX "ux_events_user_task_created_idx" ON "ux_events" USING btree ("user_id","task","created_at");--> statement-breakpoint
CREATE POLICY "daily_job_marks_select_member" ON "daily_job_marks" AS PERMISSIVE FOR SELECT TO "app_user" USING (public.is_member(location_id));--> statement-breakpoint
CREATE POLICY "daily_job_marks_insert_member" ON "daily_job_marks" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (user_id = public.current_user_id() and public.is_member(location_id));--> statement-breakpoint
CREATE POLICY "daily_job_marks_delete_member" ON "daily_job_marks" AS PERMISSIVE FOR DELETE TO "app_user" USING (public.is_member(location_id));--> statement-breakpoint
CREATE POLICY "sus_responses_select" ON "sus_responses" AS PERMISSIVE FOR SELECT TO "app_user" USING (user_id = public.current_user_id() and public.is_member(location_id) or public.has_role(location_id, array['owner']::public.member_role[]));--> statement-breakpoint
CREATE POLICY "sus_responses_insert_own" ON "sus_responses" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (user_id = public.current_user_id() and public.is_member(location_id));--> statement-breakpoint
CREATE POLICY "sus_responses_update_own" ON "sus_responses" AS PERMISSIVE FOR UPDATE TO "app_user" USING (user_id = public.current_user_id() and public.is_member(location_id)) WITH CHECK (user_id = public.current_user_id() and public.is_member(location_id));--> statement-breakpoint
CREATE POLICY "ux_events_select_owner" ON "ux_events" AS PERMISSIVE FOR SELECT TO "app_user" USING (user_id = public.current_user_id() and public.is_member(location_id) or public.has_role(location_id, array['owner']::public.member_role[]));--> statement-breakpoint
CREATE POLICY "ux_events_insert_own" ON "ux_events" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (user_id = public.current_user_id() and public.is_member(location_id));--> statement-breakpoint
-- Hand-written: Drizzle does not generate grants (DECISIONS.md 105). Events are
-- append-only for the app role; SUS answers can be replaced by their author;
-- Today marks can be set and cleared.
GRANT SELECT, INSERT ON public.ux_events TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.sus_responses TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.daily_job_marks TO app_user;
