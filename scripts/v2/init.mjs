// scripts/v2/init.mjs — creates a fresh v2 bot state, or reports the existing one.
import { pathToFileURL } from "node:url";
import { V2, readJSON, writeJSON } from "./store.mjs";
import { loadConfig } from "../lib.mjs";
import { freshV2State } from "./episode.mjs";
import { ensureStrategies } from "./strategies.mjs";

const FORCE = process.argv.includes("--force");

export function initV2() {
  const cfg = loadConfig();
  const existing = readJSON(V2.state, null);

  if (existing && !FORCE) {
    console.log("FabInvests v2 state already exists — not touching it. Pass --force to wipe and start over.");
    console.log(`  Episode: ${existing.episodeNum} (${existing.episodeId})`);
    console.log(`  Generation: ${existing.generation}`);
    console.log(`  Equity: $${existing.equity} (started at $${existing.startingCapital})`);
    console.log(`  Risk state: ${existing.riskState} | Regime: ${existing.regime}`);
    console.log(`  Leverage cap: ${existing.aggression.leverageCap}x | Kelly: ${existing.aggression.kellyFraction}`);
    return existing;
  }

  const state = freshV2State(cfg);
  writeJSON(V2.state, state);
  ensureStrategies();
  writeJSON(V2.pending, []);

  console.log(`Episode 1 started.`);
  console.log(`  Starting collateral: $${state.startingCapital}`);
  console.log(`  Leverage: ${state.aggression.leverageCap}x (ceiling ${state.aggression.leverageCeiling}x)`);
  console.log(`  Kelly fraction: ${state.aggression.kellyFraction}`);
  console.log(`  Goal: $${state.goal.target} within ${state.goal.deadlineHours}h`);

  return state;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  initV2();
}
