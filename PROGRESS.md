# PROGRESS.md

Eight stages from `SPEC.md`. Stages 0 to 5 are the MVP, 6 is the pilot, 7 comes after. Stage 8, the A/B test of the UX, is a course requirement added on 7 Dec. Each task is about an hour or less.

Rules:

- Do not start a stage until the previous one passes its done check.
- In stages 2 to 5 the manual tasks and the done check come first; the AI and offline tasks follow.
- Each stage is built on its own branch, `stage-<n>-<short-name>`, created from an up-to-date `main`.
- By default one agent, the main agent, works through the tasks in order. After each task it ticks the task here, commits, and pushes to the stage branch. Stage work never goes straight to `main`.
- Sub-agents are only for independent UI tasks, at most two at a time. Never run two tasks that touch the schema or migrations at the same time.
- The main agent checks each sub-agent result and gives an OK or a not-OK. Only after an OK does it tick the task and push. Sub-agents never push.
- When the stage's tasks are ticked and its done check passes, the main agent reviews the whole stage (tests, type check, lint, done check, `CLAUDE.md` rules, code quality), then merges the branch into `main` and pushes.
- The main agent then says the stage is finished and updates "Current stage" below. No agent starts the next stage, or picks up a task it was not given, before that.
- Then start the next stage on a new branch.
- Screens, forms, styling and small fixes go to the `ui-builder` sub-agent; the `reviewer` sub-agent checks every stage before the merge.
- Checkpoints: before a task starts it is written under "Now working on" below, with its branch and worktree. Long tasks get pushed `WIP:` commits. After a task: tick it, clear the line, commit, push.
- Every session starts with `git status`, `git worktree list` and the "Now working on" line; half-done work and leftover worktrees are finished or cleaned up first.
- Things only Filippo can do are listed in `NEXT_STEPS_FOR_FILIPPO.md`.

**Current stage: 6 (Pilot)** (stages 0 to 5 are merged, 18 Nov: the MVP's manual paths are complete; stage 4's offline counting is merged too, 20 Nov. Stage 6's "Before the pilot" block is merged; its other tasks wait for a pilot restaurant (`NEXT_STEPS_FOR_FILIPPO.md`, section 1). Stage 7's four items are merged, 20 and 21 Nov. Still open: stage 5's real-phone install check (section 2); the AI blocks of stages 2, 3 and 5, parked until `ANTHROPIC_API_KEY` exists (section 3); e-mail sending, waiting for the Resend key (section 4). Stage 8 (A/B test of the UX) is built and merged, 7 Dec; its sessions with participants wait for Filippo, section 1)

**Now working on:** nothing.

## Stage 0: Setup

- [x] Scaffold Next.js (App Router) with TypeScript strict, Tailwind and ESLint; add the `typecheck` script
- [x] Add shadcn/ui and the base components (button, input, table, dialog, form)
- [x] Add Vitest with one passing sample test; add the `test` script
- [x] Create the Supabase project; add `.env.example`, `.env.local` and the server and browser Supabase clients
- [x] Connect Drizzle: config, `db:generate` and `db:migrate` scripts, a test table migration applied to the database
- [x] Check the Drizzle RLS API names used in `SCHEMA.md` against the current docs; note any change in `DECISIONS.md`
- [x] Create the Vercel project, set the environment variables, deploy `main` — live at <https://techentr-stock-inventory-tracker.vercel.app/> (17 Nov)

**Done when:** a blank page is live at a public URL and a test table exists in the DB.

## Stage 1: Auth and ingredients

- [x] Migration: enums, `organizations`, `locations`, `memberships`
- [x] Migration: `is_member()` and `has_role()` functions; RLS policies for the three tenancy tables
- [x] `lib/db/client.ts` (runs as the signed-in user) and `lib/db/admin.ts` (server only)
- [x] Sign-up and login pages with email; session handling in `proxy.ts` (the Next.js 16 name for middleware)
- [x] First-login onboarding: create organization, first location and owner membership
- [x] Role helpers and route guards for owner, manager, staff
- [x] Signed-in app shell with navigation, usable on a phone
- [x] Migration: `ingredients` and `pack_sizes` with RLS
- [x] `lib/units`: base-unit and pack conversion with `decimal.js`, plus tests
- [x] Ingredients screen: table with name, unit, reorder point, cost
- [x] Ingredient add and edit form with Zod validation
- [x] Pack sizes editor inside the ingredient form
- [x] Settings and team screen: restaurant details, invite a user, set roles
- [x] Seed script v1: pizzeria organization, location, three test users, ingredients and pack sizes
- [x] Isolation test: a second restaurant's account cannot read or write the first one's ingredients

**Done when:** two test accounts in different restaurants cannot see each other's ingredients.

## Stage 2: Menu and recipes

- [x] Migration: `menu_items` and `recipe_lines` with RLS
- [x] Menu screen: list of POS items with mapped, unmapped and ignored status
- [x] Menu item add and edit, including modifiers as their own items
- [x] Recipe editor: add ingredient and amount per item, in base units
- [x] Confirming a recipe sets `is_mapped`; removing every line clears it
- [x] Seed script v2: the pizzeria menu with recipes (Margherita 120 g mozzarella, Quattro Formaggi 80 g)
- [x] Run the done check by hand with a full pizzeria menu — done by a headless browser (`npm run test:e2e` enters an item and its recipe through the screens) and by `tests/integration/seed-pizzeria.test.ts` (the seeded 14-item menu has a recipe for every item). A person has not clicked through it yet

**Done when:** you can enter a real pizzeria's menu with recipes for every item.

AI onboarding (after the done check) — **parked: waiting for `ANTHROPIC_API_KEY`** (`NEXT_STEPS_FOR_FILIPPO.md`, section 3). Build these on a branch `stage-2-ai-onboarding` from `main` once the key is in `.env.local` (DECISIONS.md, entry 57):

- [ ] Private `photos` Storage bucket with its access policy; migration for `ai_extractions`
- [ ] `lib/ai`: Claude client, model from `AI_MODEL`, shared error and refusal handling, saving each call to `ai_extractions`
- [ ] Zod schema and prompt for reading menu screenshots; tests against saved example outputs
- [ ] Upload screen for POS screenshots, with image resizing and the notice that images go to an AI provider
- [ ] Review screen: fix names, merge duplicates, confirm to create menu items
- [ ] Zod schema and prompt for draft recipes; save as draft `recipe_lines` with `source = ai`
- [ ] Draft recipes in the recipe editor: marked as drafts, amounts editable, confirm per item
- [ ] Confirming a recipe creates or matches its ingredients; prompt for cost and pack size

## Stage 3: Sales import and depletion

- [x] Migration: `pos_import_mappings`, `sales_imports`, `sales`, `sale_lines` with RLS and `UNIQUE(location_id, pos_order_id)`
- [x] Migration: `stock_movements` with RLS, revoked update and delete, and the blocking triggers
- [x] `lib/ledger`: append movements, stock now, stock at a time; tests
- [x] Lock an ingredient's base unit once it has movements (extend `baseUnitLocked` in `lib/ingredients`)
- [x] Depletion function (sale lines × confirmed recipe lines → movements); tests including the 2,600 g example
- [x] CSV upload and parsing with Papa Parse
- [x] Column-mapping step, saved per POS in `pos_import_mappings`
- [x] Row validation with Zod and a preview table showing errors
- [x] Confirm import in one transaction: skip orders already imported, write sales, lines and movements, store the counts
- [x] Unknown POS items are created as unmapped menu items; their lines wait with `depleted_at` null
- [x] Unmapped items screen: map to a recipe or ignore; mapping back-fills depletion
- [x] `undo_sales_import()` database function and the undo button
- [x] Import history list with imported, skipped and unmapped counts
- [x] Seed script v3: opening stock and a delivery as movements, plus a sample sales CSV for the worked example
- [x] Theoretical stock column on the ingredients screen
- [x] Integration test: the same CSV twice changes stock once; undo restores it

**Done when:** uploading the same CSV twice changes stock only once, and the mozzarella worked example gives 2,600 g.

Sales by photo (after the done check) — **parked: waiting for `ANTHROPIC_API_KEY`** (DECISIONS.md, entry 57):

- [ ] Zod schema and prompt for end-of-day reports; tests against saved example outputs
- [ ] Photo upload creates a draft `sales_imports` row with the stored photo
- [ ] Match extracted item names to menu items; unmatched names go to the unmapped queue
- [ ] Confirmation screen: photo beside the extracted lines, editable quantities, business date
- [ ] Confirm writes one synthetic sale `eod:<date>`; warn when sales already exist for that date
- [ ] Clear message when the report shows only totals and payment types

## Stage 4: Stock count and variance

- [x] Migration: `count_sessions` and `count_lines` with RLS
- [x] `lib/variance`: unexplained usage in units and euros; tests including −500 g and −€4
- [x] Mobile count screen: ingredients grouped by storage area, large inputs
- [x] Count entry by pack or base unit, converted with `lib/units`
- [x] Save draft and submit; submit stores the provisional theoretical stock
- [x] Manager approval screen: list of submitted counts, approve or reject with a note
- [x] Approval writes `count_adjust` movements as of `submitted_at`; opening counts are flagged
- [x] Late-movement correction in `lib/ledger`; tests for late sales, undo after a count, and counts approved out of order
- [x] Test: unexplained usage on a line always equals the sum of its `count_adjust` movements
- [x] Unexplained usage report: per count, theoretical, counted and difference in units and euros, sorted by euros lost
- [x] Seed script v4: the worked example's waste movement and closing count

**Done when:** the worked example's closing count shows −500 g and −€4.

Offline counting (after the done check) — **done, merged 20 Nov** (DECISIONS.md, entries 82 and 94):

- [x] Save count drafts to IndexedDB as they are typed
- [x] Sync on reconnect, idempotent through `client_id` (figures: one line per ingredient; submit: kept with its time, a repeated submit answers success; DECISIONS.md, entry 94)
- [x] Offline and "waiting to sync" indicator; test in airplane mode (`e2e/offline-count.spec.ts`, production build: the server is stopped to take the signal away)

## Stage 5: Deliveries, waste, dashboard, PWA

- [x] Migration: `deliveries` and `delivery_lines` with RLS
- [x] Log delivery screen (mobile): ingredient, pack, quantity; writes a confirmed delivery and its movements
- [x] Log waste screen (mobile): ingredient, quantity, reason
- [x] Low-stock query: theoretical stock below reorder point (at or below, as the Ingredients badge: DECISIONS.md, entry 86)
- [x] Dashboard: low-stock list, last import, last count's total unexplained usage in euros
- [x] Dashboard: top five unexplained-usage ingredients chart with Recharts
- [x] Stock history screen: every movement for one ingredient, filtered by type and date
- [x] PWA manifest and icons (Chrome reports no installability errors: `e2e/pwa.spec.ts`)
- [x] Service worker with Serwist; app shell loads offline (`e2e/pwa.spec.ts`, production build: a screen opened before and the offline screen both open with the server down)
- [ ] Install on a real phone and log a delivery from the home-screen icon — **waits for Filippo** (`NEXT_STEPS_FOR_FILIPPO.md`, section 1). Covered automatically so far: no installability errors, offline shell, delivery on a phone-sized screen

**Done when:** a staff member can log a delivery from a phone home-screen icon. **MVP complete.**

Restock by invoice photo (after the done check):

- [ ] Zod schema and prompt for supplier invoices; tests against saved example outputs
- [ ] Photo upload creates a draft delivery with the stored photo
- [ ] Match invoice lines to ingredients and pack sizes
- [ ] Confirmation screen: photo beside the lines, editable quantities and costs, per-line "update cost"
- [ ] Confirm (manager or owner) writes movements and updates ingredient costs; warn on a repeated invoice number

## Stage 6: Pilot

- [ ] Agree the pilot restaurant and get a real sales CSV export and an end-of-day report
- [ ] Set up the restaurant: location, team, ingredients, menu and recipes
- [ ] Import one real week of sales; fix what the export breaks
- [ ] Add one POS API, chosen by the pilot's POS
- [ ] First weekly count together with the restaurant
- [ ] Triage and fix the issues they hit
- [ ] Write down their feedback

**Done when:** the restaurant does at least one weekly count without your help, and you have their feedback written down.

Before the pilot (no restaurant data needed; DECISIONS.md, entry 91) — **done, merged 20 Nov**. The tasks above wait for Filippo to find the pilot (`NEXT_STEPS_FOR_FILIPPO.md`, "Find a pilot restaurant"). Branch `stage-6-pilot-setup`:

- [x] Setup import, server side: ingredients (with pack sizes) and recipes from two CSV files; check, preview, import in one transaction; tests
- [x] Setup import screen for owners and managers, with downloadable templates
- [x] Pilot checklist: what to ask the restaurant for, and how the setup goes (`docs/pilot-setup.md`)

Then stage 4's offline-counting block (above), on its own branch, so the pilot can count where there is no signal.

## Stage 7: After the MVP

Started 20 Nov at Filippo's request, while stage 6 waits for a pilot (DECISIONS.md, entry 95). Four items, each on its own branch, built and merged one after another:

Sub-recipes (prep recipes), branch `stage-7-sub-recipes` — **done, merged 20 Nov**. Later (review note): one shared line editor for menu recipes and prep recipes, instead of two copies of the picker:

- [x] Migration: `sub_recipes` and `sub_recipe_lines` with RLS; a recipe line may point at a prep recipe instead of an ingredient
- [x] `lib/sub-recipes`: create, edit, archive; no prep recipe may contain itself; cost per unit; tests
- [x] Depletion expands prep recipes into their ingredients; tests with the pizzeria's dough and sauce
- [x] Prep recipes screen: list, editor (what it makes, how much, from which ingredients), cost
- [x] Recipe editor: a prep recipe can be a line; the item's cost includes it

Suppliers and purchase orders, branch `stage-7-suppliers` — **done, merged 20 Nov**:

- [x] Migration: `suppliers`, the supplier of each ingredient, `purchase_orders` and `purchase_order_lines` with RLS
- [x] Order suggestions: per supplier, what is at or below its reorder point and how many packs reach par
- [x] Suppliers screen; purchase order screen (from the suggestions, edit, mark as sent, text to send)
- [x] Receiving a purchase order logs its delivery

Multiple locations, branch `stage-7-locations` — **done, merged 20 Nov**:

- [x] The chosen location per user (switcher in the shell for people with more than one)
- [x] An owner adds a location to the organization; team per location
- [x] Every screen and action uses the chosen location; isolation tests

E-mails, branch `stage-7-emails` — **done, merged 21 Nov** (sending starts when Filippo adds the Resend key and `CRON_SECRET`, `NEXT_STEPS_FOR_FILIPPO.md` section 4):

- [x] E-mail module with a provider key (Resend, `lib/email`; migration 0018: `email_log`, switches per location); without the key, runs are logged as skipped
- [x] Weekly owner summary: unexplained usage, top losses, low stock
- [x] Low-stock alert
- [x] Scheduled sending (Vercel Cron, protected by a secret)
- [x] Settings: an "E-mails" card (owner switches, when the last one went out) and a preview of both e-mails

Not now (need accounts, hosting or pilot data): forecasting service (Python), payments and billing, native app.

SPEC.md gives this stage no done check.

## Stage 8: A/B test of the UX (course requirement)

**In progress since 7 Dec** (Filippo checked the plan against the course requirements). Planned 7 Dec (DECISIONS.md, entry 100). The full plan, with the goal, the hypothesis and every detail, is `docs/ab-test/PLAN.md`: read it before starting. Branch `ab-test-ux` (the name the plan gives). Version A (the current app) stays unchanged throughout.

1. Variant assignment:

- [x] Table experiment_assignments (user_id, experiment, variant 'A'|'B', assigned_at), RLS. First login in experiment "ux-v1": random 50/50, kept.
- [x] Owner-only override in Settings → Experiment (set any user's variant, reset assignment).
- [x] Variant read once in the shell layout; both versions share all Server Actions, queries and lib/ code.

2. Version B, Today checklist and guided flows (Basil kitchen theme):

- [x] No sidebar; bottom tab bar with icons and text labels on every screen size: Today, Stock, Reports, Setup. Desktop: content centred at phone-like width.
- [x] Today: date and restaurant, progress bar ("2 of 4 done"), daily jobs in order: Import yesterday's sales; Log deliveries (with "No delivery today"); Count stock; Check losses. Ticks come from real data for today, with the time. The next open job is highlighted with a big Start button; jobs can run out of order. Below: "Other tasks" (Log waste, Add ingredient, Stock history).
- [x] Every job is a guided flow: one step per screen, "Step x of n", progress bar, big Back/Next in a fixed bottom bar, plain language, only the fields the step needs.
  - [x] Import sales: file → check columns → confirm → done.
  - [x] Log delivery: ingredient → pack and quantity → add another or finish → done.
  - [x] Count stock: one ingredient per screen, grouped by storage area, "Item 4 of 12", BLIND (never show expected amounts), pack and loose entry, skip and return, review list, submit.
  - [x] Check losses: top 3 ingredients by euro loss from the last approved count with one-line explanations, then "Open full report".
  - [x] Each flow ends on a Done screen back to Today with the job ticked.
- [x] Stock = ingredients and levels. Reports = unexplained usage, history, experiment results. Setup = ingredients, menu and recipes, suppliers, locations, team, settings.
- [x] Version A stays exactly as it is, including its icon-only bottom bar on phones. Don't improve A during this work.

3. Event tracking:

- [x] Table ux_events (id, user_id, location_id, experiment, variant, event, task, screen, created_at, meta jsonb), RLS, inserted via a Server Action, no personal data in meta.
- [x] Events: screen_view, task_started, task_completed, task_error, task_abandoned; in B also step_viewed.
- [x] Tasks: import_sales, log_delivery, count_stock (count submitted), find_top_loss (opening the detail of the largest euro loss in the last approved count).
- [x] Duration = task_completed minus the latest task_started for that user and task.

4. Results page (owner only, Reports → Experiment, both versions):

- [x] Per variant: users; per task completion rate, median and mean time, errors per attempt, abandon rate; bar chart of median time per task, A vs B.
- [x] Note "Too few users for a reliable conclusion" under 10 users per variant.
- [x] Export CSV: raw ux_events and a per-user summary. Toggle to exclude demo and owner accounts.

5. Test kit (`docs/ab-test/`):

- [x] protocol.md: hypothesis, random assignment, the four tasks with exact instructions on the demo restaurant, running a session, resetting demo data.
- [x] task-sheet.md for participants.
- [x] sus.md: System Usability Scale (10 questions) and scoring; in-app SUS form after the tasks (table sus_responses), average SUS per variant on the results page.
- [x] results-template.md for the course report.

6. Finish:

- [x] Seed test accounts testA1, testA2, testB1, testB2 @pizzeria-demo.example.com, fixed to their variant.
- [x] Playwright e2e: the four tasks in both versions, events recorded, results page shows them.
- [x] Screenshots of Version B (phone and desktop) in docs/screenshots/ab-test.
- [x] Reviewer check, merge to main, live check.
- [x] "A/B test" section in NEXT_STEPS_FOR_FILIPPO.md: running a session, switching variants, reading results, exporting CSV.
- [x] Ownership: Opus for schema, tracking and results logic; ui-builder (Sonnet) for screens. WIP commit at least every 20 minutes.

**Done when:** Both versions run, users are assigned at random, the four tasks are logged in both, and the results page and CSV export show A vs B.

## Stage 9: Team demo, owner charts, end-of-day receipt photos

Planned 7 Dec with Filippo. Teammates should be able to try every part of the app; owners get charts of how the kitchen is doing; the end-of-day report can be read from a photo without an AI key (Tesseract, in the browser).

- [x] Team logins: Trattoria A (Version A) and Trattoria B (Version B), `npm run team:accounts -- <password>`.
- [x] Team demo data: per restaurant an owner, a manager and three staff; three weeks of daily sales, deliveries and waste by different staff, weekly approved counts; a count waiting for approval and one in progress; suppliers with a received and an open purchase order; prep recipes (tomato sauce, pizza dough) in the pizza recipes; a reset option. A/B participant restaurants stay unchanged. Done 8 Dec: `scripts/seed/team-history.ts`, run by `npm run team:accounts -- <password> [--reset]`.
- [x] Tour sheet for teammates (both versions, each role): `docs/team-tour.md`. Version B managers had no way to the waiting counts: "Approve counts" added to Today's other tasks.
- [x] Owner charts on the owner's landing page (Dashboard in A, Today in B; managers and staff unchanged, so the A/B test is not affected): sales and food cost per week, unexplained usage per count, waste per week by reason, purchases against ingredient cost of sales.
- [x] Ten printable test receipts (end-of-day reports in four made-up till layouts, with awkward cases and a totals-only one) with an answer key each. Done 8 Dec: `docs/receipts` (PNGs, `receipts-to-print.pdf`, `answers.md`), made by `scripts/receipts/make-receipts.ts`.
- [x] Demo pair (11 Dec): a report dated today that imports, and receipt 01 that warns about counting sales twice: `docs/receipts/demo/demo-receipts-to-print.pdf`, one A4 page, 58 mm wide like a narrow till roll. Make it again on the day of a demo with `npx tsx scripts/receipts/make-receipts.ts --demo`. Both checked on the live site with a throwaway restaurant.
- [x] Receipt reading: Tesseract in the browser with image clean-up, line parser, fuzzy match to menu items; accuracy check against the ten receipts. Done 8 Dec: `lib/receipts` (parse, match, ocr-client, import), 55 of 55 item lines on the digital receipts (`npx tsx scripts/receipts/accuracy.ts [folder]`); server side: private `photos` bucket (migration 0021), Server Actions in `app/(app)/import/photo/actions.ts`, DECISIONS 110.
- [x] Review screen: photo beside the lines read, editable quantities and items, business date, warning when sales exist for that date; confirm imports like a CSV import (depletion, undo). Done 8 Dec: `/import/photo` (link on Import sales; Version B's Today flow unchanged), `e2e/receipt-photo.spec.ts`, screenshots in `docs/screenshots/receipt-photo/`.
- [x] Reviewer check, merge to main (Filippo merged it, 8 Dec). Live check 9 Dec: `demo-restaurant` passes against the live site (commit 175644d).

## Brand: StoQ (9 Dec)

Filippo renamed the product StoQ and supplied the logo (DECISIONS 111). Branch `brand-stoq`.

- [x] Brand files from the originals (`docs/brand`, `docs/brand/make-brand.py`): logo and mark, `-light` versions for dark backgrounds, tab, PWA and Apple icons.
- [x] Name: manifest ("StoQ", "Stock control for restaurants"), titles, landing, login, sign-up, offline screen, docs.
- [x] Logo in the screens (`components/brand/stoq-logo.tsx`): Version A sidebar, phone top bars, Version B Today, landing, login, sign-up, offline. Screenshots in `docs/screenshots/brand`.
- [x] E-mails: logo at the top (absolute URL), sender "StoQ <address>".
- [x] Checks: unit and integration tests, e2e, PWA installability (no errors), merge to main, live check of the logo and tab icon.

