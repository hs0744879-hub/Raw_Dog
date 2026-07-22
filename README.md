# FabInvests

A paper trading bot. It trades real, live market prices with fake money —
crypto, US stocks, and Indian stocks — using deterministic strategies (zero
AI tokens at trade time), real leverage/liquidation math, real fees, real
slippage, and real funding. A Next.js dashboard shows what it's doing in
real time.

**The one rule above every other rule: honesty.** It never fakes a fill, a
price, or a profit. It has no guaranteed edge. It can lose everything. It is
a simulation — never point it at real money. Nothing here is financial
advice.

## Prerequisites

- [Node.js](https://nodejs.org) (LTS)
- [pnpm](https://pnpm.io) (`corepack enable pnpm` or `npm install -g pnpm`)

The trading engine itself (`scripts/`) has **zero dependencies** — it only
uses built-in Node. Only the dashboard (`web/`) needs packages installed.

## Quick start

From the project root:

```bash
# 1) Install the dashboard's dependencies (one-time)
cd web
pnpm install
cd ..

# 2) Start a fresh run (only needed once, or after a full reset)
node scripts/v2/init.mjs

# 3) Start the bot so it keeps trading in the background
node scripts/v2/engine.mjs
```

In a second terminal:

```bash
cd web
pnpm dev
```

Then open **http://localhost:3000** in your browser.

## Useful variations

- `node scripts/v2/engine.mjs --once` — run a single trading cycle instead
  of looping forever (handy for testing).
- `node scripts/v2/init.mjs --force` — wipe the current run and start over
  from Episode 1. This clears the bot's current position and equity, but
  keeps what it has *learned* (generation, strategy stats, aggression
  level) since that lives separately.
- `pnpm dev -p 3002` (from `web/`) — run the dashboard on a different port
  if 3000 is already taken.

## How it's organized

- `config.json` — every tunable number: starting capital, goal, fees,
  leverage limits, risk gates.
- `scripts/` — the engine: price data, indicators, strategies, position
  sizing, the evolution "brain" that promotes/retires strategies, the
  world/news layer, and the main loop (`scripts/v2/engine.mjs`).
- `data/` — everything the bot reads and writes: current state, trade
  history, episode history, banked lessons. Gets created/updated as it runs.
- `web/` — the Next.js dashboard that reads from `data/` and shows it live.

## Stopping and restarting

Close the two terminal windows to stop the bot and the dashboard. To start
again later: `node scripts/v2/engine.mjs` from the project root, and
`pnpm dev` from `web/`.
