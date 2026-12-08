[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/Gemmahadi/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/Gemmahadi/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar

A token launch radar for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01): it reads a sealed snapshot of every protocol DefiLlama tracks, works out which ones still record no token, ranks them by what their launch would be worth, and hands in a web dashboard with the board, a detail view for each protocol, and the steps to farm it.

## What it scores

- **226 rows**: all 40 watchlist protocols, plus 186 pre-token protocols below the $50M watchlist floor found by the early radar.
- **24 live-token protocols set aside** with their market caps, shown apart from the ranking — a market cap is a fact, not a model.
- **Top of the board**: Steakhouse Financial, implied $422.2M; the board runs down to $582,369 at rank 226.

A protocol counts as pre-token when its index entry records no token at all: no market cap, no CoinGecko id, no symbol. The early radar leaves two kinds out on purpose: centralised exchanges (their TVL is custody, not protocol usage, and a CEX token launch is a corporate decision, not a farmable event) and names ending in a version marker such as "V2" (pools of another protocol, not a protocol of their own). The watchlist is the floor, never the ceiling: every watchlist slug is ranked regardless.

One honest limit: the snapshot carries no underlying-asset field, so a wrapped or staked product of a token that trades cannot be told apart from a protocol of its own from the ten fields alone. The board relies on the curated watchlist for that judgment, and the giants that fall under it (wrapped and bridged assets above the floor) are not on the watchlist, so they never enter the ranking.

## The model (radar-gw-1)

Every row is scored by one function of the snapshot's own figures — TVL, seven-day growth, and how long the protocol has run with no token. No protocol name is special-cased.

```
implied = round( tvl_usd x 0.20
  x (1 + clamp(change_7d, -50, +100) / 100 x 0.80)
  x (0.65 + min(age_days, 1460) / 1460 x 0.35) )
```

- **A fifth of TVL.** A launch is priced against the value already locked in the protocol; 0.20 is the round, conservative end of what new launches have fetched against their own TVL.
- **Growth, clamped.** A single week cannot more than double a protocol or cut it below three fifths. The clamp tames the snapshot's wildest week (+4,448% for one protocol, held to +100%) without pretending it never happened.
- **Tenure.** A protocol that has run for years with no token carries more pent-up value than one listed last month, so the factor rises from 0.65 to 1.00 over four years; an unknown listing age counts as 365 days.

The dashboard states the formula, shows each row's breakdown (TVL, growth, age, both multipliers, implied value), and recomputes the row from its figures to check the number `board.json` carries.

## Farm plans

Every protocol gets seven steps, each with an explicit cost and time: a fresh wallet, funding the chain, the category's core action (lending, liquidity, staking, bridging, margin, curator vault, and more, picked from the protocol's own category), a weekly qualifying action, a hold period that slides from 90 days for a newly listed protocol to 30 days after four years, a points/rewards check that only ever claims through the protocol's own published link, and a farm log with an exit plan. Capital follows the protocol's TVL: $250 at $5B+, $150 at $1B+, $100 at $100M+, $50 below that.

## The dashboard

A static page, no framework and no network: `dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js` (28,742 bytes together, under the 64 KB dossier text cap) read `data.js` beside them. It sorts by rank, name, TVL, 7-day growth, or age; filters by search text, category, chain, minimum TVL, and watchlist-only; and opens a detail view per protocol (also deep-linkable: `index.html#p=<slug>`, `index.html#category=Risk%20Curators`).

## How to run

Requires Node.js 22.18+ (type stripping, standard library only, no install):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

With no `--input` it reads the sealed `/input/snapshot.json` and writes to `/output` (or `MAKEFUN_OUTPUT_DIR`). It writes `board.json`, `data.js`, `dashboard/`, `screenshots/`, and `dossier.json` (last, via the vendored make.fun library in `vendor/makefun-board.ts`).

## How to verify

```sh
node check.mjs out <snapshot.json>   # the seven gate rows, plus a no-network and a data-agreement check
```

`check.mjs` verifies the dashboard files, the board file, the value ordering, watchlist coverage (all 40 slugs, 186 rows outside), the farm steps, the screenshots, and that `dossier.json` is byte-for-byte what `buildDossier` writes. Run `main.ts` twice into two directories and `diff -r` them: the program is deterministic, both runs write identical bytes.

## Layout

```
main.ts                  entrypoint: read the snapshot, score, write the outputs
lib/radar.ts             the model, the board, the farm plans, the snapshot parser
vendor/makefun-board.ts  make.fun's dossier library, copied from the official kit
dashboard/               index.html, app.css, app.js — the page the judge reads
screenshots/              1-board.png, 2-detail.png, 3-filtered.png (1440x900)
check.mjs                local gate self-check (see above)
```

## License

MIT. See [LICENSE](LICENSE).
