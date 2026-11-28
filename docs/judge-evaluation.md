# Judge evaluation

Generated 2026-11-28T13:12:35.604Z by `npm run eval:judge`.

This is a position-bias and score-stability check, not a benchmark of model quality. Each stored battle is re-judged with the two answers swapped. A fair judge should reach the same decision after the swap (with the winner mapped back), and each answer's score should stay close.

## Summary

| Metric | Result |
|---|---:|
| Stored battles re-judged | 4 |
| Winner agreement after swap | 100.0% (4/4) |
| Mean absolute score change | 0.50 points |
| Judge picked the first-position answer | 50.0% of 8 judgments |
| Average swapped-judge latency | 1500 ms |
| Judge mode | fallback |

## Per battle

| Bout | Fighters | Original winner | Winner after swap (mapped) | Agree | Score change A / B |
|---|---|---|---|---:|---:|
| 1 | Cohere vs Groq | solution_2 | solution_2 | yes | 1.0 / 0.0 |
| 2 | Cohere vs Groq | solution_2 | solution_2 | yes | 1.0 / 0.0 |
| 3 | Cohere vs Groq | solution_2 | solution_2 | yes | 1.0 / 0.0 |
| 4 | Cohere vs Groq | solution_2 | solution_2 | yes | 1.0 / 0.0 |

## Caveats

- The first judgment is the verdict stored when the battle ran, not a fresh same-order run. The judge model or its version may have changed since.
- The sample is small and comes from real fallback-mode battles. It says nothing about answer quality beyond this judge.
- Score scales are not calibrated. A two-point shift is not twice as bad as a one-point shift.
