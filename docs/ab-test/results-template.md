# A/B test results: template for the course report

Fill in the brackets. The figures come from Reports → Experiment (with "Leave out demo and owner accounts" on) and the two CSV exports. See [protocol.md](protocol.md) for how the sessions were run.

## 1. Question and hypothesis

Restaurant staff must do a few stock jobs every day: import the till's sales, log deliveries, count stock and check where money is lost. We compared two interfaces for these jobs:

- **Version A**: a menu of screens; the user finds the right screen.
- **Version B**: a "Today" checklist of the day's jobs, each done as a step-by-step guided flow.

**Hypothesis:** users complete the daily tasks faster and with fewer errors in Version B than in Version A.

## 2. Method

- **Design:** between-subjects; each participant used one version.
- **Participants:** [N] people ([who: students, restaurant staff, ...]), none had used the app before. Version A: [n_A], Version B: [n_B].
- **Assignment:** random, by the app on first login (fair coin). [If any accounts were set by hand to even out the groups: how many, and why.]
- **Setting:** [date(s), place], one laptop in Chrome, [window size]. Facilitator: [names]. No help during tasks; 5-minute limit per task.
- **Data:** each participant had a fresh copy of the same demo restaurant.
- **Tasks:** (1) import a day of sales from a CSV file, (2) log a delivery of two products, (3) find the ingredient with the largest euro loss at the last count and open it, (4) count eight items in the walk-in fridge and submit.
- **Measures:** completion rate, time on task (from the task's first screen to the saved result, recorded by the app), errors per attempt, abandon rate, and the System Usability Scale (SUS, 0 to 100).

## 3. Results

### Per task

| Task | Version | Completion rate | Median time | Mean time | Errors per attempt | Abandon rate |
| --- | --- | --- | --- | --- | --- | --- |
| Import sales | A | [ ] | [ ] | [ ] | [ ] | [ ] |
| | B | [ ] | [ ] | [ ] | [ ] | [ ] |
| Log delivery | A | [ ] | [ ] | [ ] | [ ] | [ ] |
| | B | [ ] | [ ] | [ ] | [ ] | [ ] |
| Find biggest loss | A | [ ] | [ ] | [ ] | [ ] | [ ] |
| | B | [ ] | [ ] | [ ] | [ ] | [ ] |
| Count stock | A | [ ] | [ ] | [ ] | [ ] | [ ] |
| | B | [ ] | [ ] | [ ] | [ ] | [ ] |

[Insert the chart "median time per task, A vs B" from the results page.]

### Usability (SUS)

| Version | Participants who answered | Mean SUS |
| --- | --- | --- |
| A | [ ] | [ ] |
| B | [ ] | [ ] |

### Is the difference real?

[Optional, if the course asks for a test. With small groups and skewed times, use a Mann-Whitney U test on the per-participant times of each task (from the per-participant CSV), and on the SUS scores. Report U and p for each. With fewer than 10 people per version, say that the test has little power and treat the result as an indication.]

### What we saw

[Two to five observations from the observation notes, for example where people got stuck, which words confused them, what they liked. Quote short remarks.]

## 4. Discussion

- **Hypothesis:** [supported / partly supported / not supported], because [the figures that matter].
- **Faster?** [Tasks where B was faster or slower, and by how much.]
- **Fewer errors?** [Same for errors and abandons.]
- **Limitations:**
  - [Sample size and who the participants were: not real restaurant staff?]
  - [One laptop, no phone; real staff often use a phone.]
  - [First use only: the test measures how easy each version is to learn, not long-term use.]
  - [Version A's clock starts on the task's screen, so the time to find that screen is not counted; this favours A.]
  - [Anything that went wrong in a session.]

## 5. Conclusion and decision

[One paragraph: which version we keep or how we combine them, and what we would test next.]
