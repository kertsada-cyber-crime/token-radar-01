# UNMINTED — Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kertsada-cyber-crime/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kertsada-cyber-crime/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**UNMINTED** ranks every pre-token protocol in the frozen DefiLlama snapshot
(2026-11-14, 758 protocols) by implied value — what a token would be worth
if it launched, times the odds it ever launches — and gives each one a
costed farm plan.

## The model (radar-2, fitted in this run)

- **Launch value** — a log-log line fitted on the 128 protocols whose
  tokens already trade: `ln(mcap) = 6.965 + 0.522 · ln(TVL)`. Size pays,
  with diminishing returns. No flat 0.25× multiple.
- **Token odds** — a logistic fit on the 645 protocols with a listing date:
  the odds a protocol records a token rise with age (20% at 60 days, 44%
  at one year, 55% at two, 61% at three). Brier 0.226 vs a 0.250 base rate.
- **Implied value = launch × odds**, ranked highest first. P25–P75 bands
  come from the peers' own residual spread; 50.8% of peers fall inside
  them (50% nominal).

Every extra term the research tried — seven-day growth, age inside the
value fit, chain count, a per-category shift — was run through
leave-one-out and walk-forward tests and **failed at least one**, so none
of them is in the model. The dashboard's evidence table lists them with
their numbers: tested, not kept.

## The board

- **40/40 watchlist covered**, plus every other rankable pre-token
  protocol below the floor — over 300 rows, all 758 protocols accounted
  for in exactly one group.
- **Farm verdicts with arithmetic**: each plan costs ~$6 to set up, $2 a
  week, $6 to claim; the expected gain assumes a 0.0005% share of implied
  value at a $5,000 deposit (√-scaled, stated as an assumption). Net of
  fees over hours, against a $25/h hurdle, gives FARM / MARGINAL / SKIP.
  Most rows are SKIP, and the board says so.
- **Dashboard**: sortable and filterable board, per-protocol detail view
  with the model breakdown and farm plan, a live-token view set apart,
  out-of-sample evidence tables, and a scatter of the ranked rows against
  the fitted size curve. Static, no network.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only. `main.ts` writes `board.json`,
`data.js`, `dashboard/`, `screenshots/` and `dossier.json` to the
output directory. Deterministic: two runs write the same bytes.

Built for the make.fun bounty
[Build the best token launch radar](https://make.fun/bounty/token-radar-01).
Implied value is this radar's claim, never a promise; a protocol
"records no token", never "has none". License: MIT.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
