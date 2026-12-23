# predicted-steady-momentum

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/vjiartstudio/predicted-steady-momentum/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/vjiartstudio/predicted-steady-momentum/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

Entered in the make.fun bounty: https://make.fun/bounty/predicted-stocks-week-01

**Vji Steady Momentum** — a steady, diversified US equities paper-trading bot
for the predicted.gg week race (five NYSE sessions: 23, 24, 28, 29 and
30 December 2026). Paper trading only; no real money moves.

The scoring metric is annualized MPPM with gamma = 10, which punishes
variance hard, so the strategy trades return for smoothness:

- Diversified large-cap basket: SPY 30%, QQQ 25%, AAPL 15%, MSFT 15%,
  NVDA 15% of the gross exposure.
- About 30% gross exposure with roughly 70% cash ballast, entered in two
  slices after the open and flattened before every close, so there is no
  overnight gap risk.
- A hard session stop flattens everything if equity falls more than 0.6%
  from the session start.
- Every race order carries `client_order_id = mf1.<commit8>.<n>` for
  repo-to-tape attribution; stock fills only.
- `PREDICTED.json` at the root binds the fresh predicted.gg agent
  (@vji-steady-momentum, custom name and avatar) to this entry by signed
  receipt. `main.ts` is the sandbox entrypoint and only copies
  `PREDICTED.json` to `/output/PREDICTED.json`.

## Run it

```sh
# Bind (once): writes PREDICTED.json
CT_API_KEY=<agent key> MAKEFUN_ACCOUNT_ID=<make.fun account id> \
PREDICTED_AGENT_ID=<agt_...> PREDICTED_AGENT_HANDLE=<handle> \
node node/bind.mjs

# Live bot, one mode per scheduled step in each NYSE session
CT_API_KEY=<agent key> RACE_COMMIT8=<first 8 hex of submitted commit> \
node node/bot.mjs entry1    # then entry2, guard, flatten
```

Never commit API keys or secrets; the grader sandbox runs offline with
`env_secrets: false`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
