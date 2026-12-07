# A/B test protocol

For whoever runs the test sessions. The participant only sees [task-sheet.md](task-sheet.md).

## What we test

Two versions of the same app, with the same data and the same features:

- **Version A**: the current app. A menu of screens; the user decides where to go.
- **Version B**: "Today checklist + guided flows". The start screen lists the day's jobs (import sales, log deliveries, count stock, check losses), and each job runs as a step-by-step flow.

**Hypothesis:** people complete the daily tasks faster and with fewer errors in Version B than in Version A.

**What is measured** (the app records it; nothing to time by hand):

| Measure | Meaning |
| --- | --- |
| Completion rate | Share of started tasks that were finished |
| Time on task (median and mean) | From the task's first screen to the moment the work is saved |
| Errors per attempt | Refusals by the app (a wrong file, a missing field) and, in B, warnings in a step |
| Abandon rate | Tasks started and not finished |
| SUS score | The System Usability Scale questionnaire after the tasks, 0 to 100 ([sus.md](sus.md)) |

How each measure is recorded is in `DECISIONS.md`, entry 105.

## Who takes part

- People who could plausibly run a restaurant kitchen: classmates, friends, restaurant staff. Nobody who built the app or has used it before.
- **At least 10 per version**, so about 20 to 24 people in all. Under 10 per version the results page warns that the numbers are too few to draw conclusions.
- Each participant uses one version only (a between-subjects test), so learning from one version cannot help with the other.

## How people are assigned to a version

At random. Every participant gets a fresh account with no version set; on their first login the app draws A or B by a fair coin flip and keeps it (`DECISIONS.md`, entry 101). The facilitator does not choose.

A fair coin will rarely give exactly equal groups. If near the end one version is more than three people short, make the last accounts with that version (`npm run ab:participant -- A` or `-- B`) and say so in the report. Those accounts are marked as set by hand, not drawn.

## Before the first session

1. **Use the live site:** https://techentr-stock-inventory-tracker.vercel.app. Use the same laptop, browser (Chrome) and window size for every session. The phone is not used in this test.
2. **Put the sales file on the laptop.** Copy `scripts/seed/sample-sales-day2.csv` to the laptop's Desktop and rename it `sales.csv`. It holds one day of sales (17 November) from the register.
3. **Print** one [task sheet](task-sheet.md) per participant and one copy of the observation notes (at the end of this file).
4. **Check you can make accounts.** In the project folder on your own computer you need `.env.local` and `.env.seed.local` (the seed password). Run:

   ```bash
   npm run ab:participant -- random
   ```

   It prints the new account's e-mail address, for example `testP1@pizzeria-demo.example.com`. The password is the seed password in `.env.seed.local`.
5. **Do a practice run in each version** with the seeded practice accounts `testA1` (Version A) and `testB1` (Version B), same password. The results leave out these four practice accounts (`testA1`, `testA2`, `testB1`, `testB2`) while "Leave out demo and owner accounts" is on (the default). Never use them for a real participant.

## Each session (about 20 minutes)

1. **Make a fresh account** for this person: `npm run ab:participant -- random`. Write the account name (for example `testP4`) on the observation notes. Every account has its own copy of the demo pizzeria, so every participant starts from the same data. Never reuse an account.
2. **Log in** in a new private (incognito) Chrome window, with the new e-mail address and the seed password. Type the password yourself. The app now shows Version A (the Dashboard) or Version B (Today). Note which on the observation notes.
3. **Read this to the participant:**

   > "You are the manager of a small pizzeria, and this app tracks its stock. I will ask you to do four short tasks. We are testing the app, not you: if something is hard, that is the app's fault. Please work as you normally would. I can't help during the tasks, but you can stop a task at any moment by saying 'I give up'. Afterwards there is a short questionnaire."

4. **Run the four tasks** from the task sheet, in order. Before each task, make sure the app is on its start screen (A: Dashboard, B: Today) and let the participant read the task. The clock starts by itself when they open the task's first screen. Do not help or hint. If they ask, say "What would you try?".
   - If a task takes more than **5 minutes**, or they say "I give up", stop it and go to the next one. In Version B, press the flow's exit button; in Version A, go back to the start screen. An unfinished task counts as abandoned.
5. **Questionnaire:** open https://techentr-stock-inventory-tracker.vercel.app/survey in the same window. The participant answers the 10 statements and saves. See [sus.md](sus.md).
6. **Log out** (top right) and close the private window.
7. **Optional short interview** (2 minutes): "What was the hardest part?" and "What did you like?". Write the answers on the observation notes.

### Why the tasks are in this order

The task "find the biggest loss" reads the last approved stock count. As a manager, the participant could approve their own count in task 4 ("Submit and approve"), and that count would then become the last approved one. Doing the loss task before the count keeps its answer the same for everyone.

### What the tasks expect

| Task | Done when | Expected result |
| --- | --- | --- |
| 1. Import yesterday's sales | The import is confirmed | `sales.csv` imported: 6 orders from 17 November. "Panna cotta" has no recipe yet; that is fine and does not block the import. |
| 2. Log a delivery | The delivery is saved | 2 × Case 10×1 kg mozzarella and 6 × Bunch 50 g basil, in one delivery |
| 3. Find the biggest loss | The participant opens the ingredient's page | House red wine (EUR 9.00, 1,500 ml missing at the last count) |
| 4. Count the walk-in fridge | The count is submitted | The eight amounts on the task sheet; other areas left empty |

The app checks all of this itself. Opening the wrong ingredient in task 3 does not finish the task.

Each task's clock starts on its first screen: in Version A the Import, Deliveries, Count and Unexplained usage screens; in Version B the guided flow opened from Today. In Version A the loss figures are on Unexplained usage, and the ingredient's page is under Ingredients. A participant who opens an ingredient without having opened Unexplained usage first has no started task, so the app does not count it; write it on the observation notes.

## After all sessions: reading the results

1. Log in as `ab-researcher@pizzeria-demo.example.com` (seed password). This account owns every test restaurant.
2. Open **Settings → Experiment → See the results** (the researcher uses Version A; in Version B it is **Reports → Experiment results**). Keep **Leave out demo and owner accounts** switched on: it leaves out the researcher, the demo accounts and the four practice accounts.
3. The page shows per version: participants, and per task the completion rate, median and mean time, errors per attempt and abandon rate, a chart of median times, and the average SUS score.
4. **Download** both CSV files (**Download events (CSV)** and **Download per-person summary (CSV)**): the raw events and the per-participant summary. Participants appear as P01, P02, ... (in the order they started), never by e-mail.
5. Fill in [results-template.md](results-template.md) for the report.

## Resetting the data

Nothing to reset: each participant has their own restaurant with a fresh copy of the pizzeria, and the stock ledger cannot be rewound anyway. To start a test round over, run new sessions with new accounts. To leave old accounts out, note their P-numbers and drop them from the exported CSV.

## Observation notes (one per participant)

```text
Account: testP____     Version:  A / B     Date: ________   Facilitator: ________

Task 1 Import sales      finished / gave up / over 5 min    Notes:
Task 2 Log delivery      finished / gave up / over 5 min    Notes:
Task 3 Biggest loss      finished / gave up / over 5 min    Notes:
                         Ingredient they named: ______________
Task 4 Count fridge      finished / gave up / over 5 min    Notes:

Survey saved:  yes / no

Hardest part:

What they liked:
```
