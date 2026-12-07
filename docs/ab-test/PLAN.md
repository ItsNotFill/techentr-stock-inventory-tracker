# Stage 8: A/B test of the UX

Goal: the app shows two complete UX versions with the same data and features, assigns users at random, logs how they do the same four tasks, and shows the results. Version A = the current app, unchanged. Version B = "Today checklist + guided flows". Hypothesis: users complete daily tasks faster and with fewer errors in B. Build on branch ab-test-ux.

## 1. Variant assignment
- Table experiment_assignments (user_id, experiment, variant 'A'|'B', assigned_at), RLS. First login in experiment "ux-v1": random 50/50, kept.
- Owner-only override in Settings → Experiment (set any user's variant, reset assignment).
- Variant read once in the shell layout; both versions share all Server Actions, queries and lib/ code.

## 2. Version B: Today checklist + guided flows (Basil kitchen theme)
- No sidebar; bottom tab bar with icons and text labels on every screen size: Today, Stock, Reports, Setup. Desktop: content centred at phone-like width.
- Today: date and restaurant, progress bar ("2 of 4 done"), daily jobs in order: Import yesterday's sales; Log deliveries (with "No delivery today"); Count stock; Check losses. Ticks come from real data for today, with the time. The next open job is highlighted with a big Start button; jobs can run out of order. Below: "Other tasks" (Log waste, Add ingredient, Stock history).
- Every job is a guided flow: one step per screen, "Step x of n", progress bar, big Back/Next in a fixed bottom bar, plain language, only the fields the step needs.
  - Import sales: file → check columns → confirm → done.
  - Log delivery: ingredient → pack and quantity → add another or finish → done.
  - Count stock: one ingredient per screen, grouped by storage area, "Item 4 of 12", BLIND (never show expected amounts), pack and loose entry, skip and return, review list, submit.
  - Check losses: top 3 ingredients by euro loss from the last approved count with one-line explanations, then "Open full report".
  - Each flow ends on a Done screen back to Today with the job ticked.
- Stock = ingredients and levels. Reports = unexplained usage, history, experiment results. Setup = ingredients, menu and recipes, suppliers, locations, team, settings.
- Version A stays exactly as it is, including its icon-only bottom bar on phones. Don't improve A during this work.

## 3. Event tracking
- Table ux_events (id, user_id, location_id, experiment, variant, event, task, screen, created_at, meta jsonb), RLS, inserted via a Server Action, no personal data in meta.
- Events: screen_view, task_started, task_completed, task_error, task_abandoned; in B also step_viewed.
- Tasks: import_sales, log_delivery, count_stock (count submitted), find_top_loss (opening the detail of the largest euro loss in the last approved count).
- Duration = task_completed minus the latest task_started for that user and task.

## 4. Results page (owner only, Reports → Experiment, both versions)
- Per variant: users; per task completion rate, median and mean time, errors per attempt, abandon rate; bar chart of median time per task, A vs B.
- Note "Too few users for a reliable conclusion" under 10 users per variant.
- Export CSV: raw ux_events and a per-user summary. Toggle to exclude demo and owner accounts.

## 5. Test kit (docs/ab-test/)
- protocol.md: hypothesis, random assignment, the four tasks with exact instructions on the demo restaurant, running a session, resetting demo data.
- task-sheet.md for participants.
- sus.md: System Usability Scale (10 questions) and scoring; in-app SUS form after the tasks (table sus_responses), average SUS per variant on the results page.
- results-template.md for the course report.

## 6. Finish
- Seed test accounts testA1, testA2, testB1, testB2 @pizzeria-demo.example.com, fixed to their variant.
- Playwright e2e: the four tasks in both versions, events recorded, results page shows them.
- Screenshots of Version B (phone and desktop) in docs/screenshots/ab-test.
- Reviewer check, merge to main, live check.
- "A/B test" section in NEXT_STEPS_FOR_FILIPPO.md: running a session, switching variants, reading results, exporting CSV.
- Ownership: Opus for schema, tracking and results logic; ui-builder (Sonnet) for screens. WIP commit at least every 20 minutes.
