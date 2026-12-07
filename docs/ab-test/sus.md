# System Usability Scale (SUS)

The SUS (John Brooke, 1986) is a standard ten-statement questionnaire about how usable a system feels. It is short, works with small groups, and gives one score from 0 to 100 that can be compared between the two versions.

## In the app

After the four tasks, the facilitator opens `/survey` in the participant's session ([protocol.md](protocol.md), step 5). The participant answers each statement from 1 (strongly disagree) to 5 (strongly agree) and saves. The answers are stored in `sus_responses`, one row per person (answering again replaces it). The results page (Reports → Experiment) shows the average score per version.

## The ten statements

"The app" means the stock app they just used.

| # | Statement |
| --- | --- |
| 1 | I think that I would like to use this app frequently. |
| 2 | I found the app unnecessarily complex. |
| 3 | I thought the app was easy to use. |
| 4 | I think that I would need the support of a technical person to be able to use this app. |
| 5 | I found the various functions in this app were well integrated. |
| 6 | I thought there was too much inconsistency in this app. |
| 7 | I would imagine that most people would learn to use this app very quickly. |
| 8 | I found the app very cumbersome to use. |
| 9 | I felt very confident using the app. |
| 10 | I needed to learn a lot of things before I could get going with this app. |

Scale for each: 1 = strongly disagree, 2 = disagree, 3 = neutral, 4 = agree, 5 = strongly agree.

## Scoring

The app scores each person like this (`lib/tracking/stats.ts`, `susScore`):

1. Odd statements (1, 3, 5, 7, 9) are positive: points = answer − 1.
2. Even statements (2, 4, 6, 8, 10) are negative: points = 5 − answer.
3. Add the ten points (0 to 40) and multiply by 2.5. The result is 0 to 100.

Example: answers 4, 2, 4, 1, 3, 2, 5, 1, 4, 2 give 3 + 3 + 3 + 4 + 2 + 3 + 4 + 4 + 3 + 3 = 32 points, × 2.5 = **80**.

The score per version is the mean over its participants.

## Reading the score

A SUS score is not a percentage. Across many studies the average is about **68**. Rough guide (Bangor, Kortum and Miller, 2009):

| Score | Reading |
| --- | --- |
| Above 80 | Excellent |
| 68 to 80 | Good, above average |
| 51 to 68 | OK, below average |
| Below 51 | Poor |

With about ten people per version, read differences of a few points as noise. A gap of 10 points or more is worth reporting.

## On paper

If the app cannot be used for the questionnaire, print the table above with a 1 to 5 column per statement, score it by hand as above, and add the scores to the per-participant CSV yourself.
