// scripts/v2/episode.mjs — the episode loop: one run start-to-end, then a reset
// that carries learning (generation, aggression, lifetime stats) forward.
import { now, appendJSONL, V2 } from "./store.mjs";

export function freshV2State(cfg) {
  const t = now();
  const capital = cfg.v2.startingCapital;
  return {
    version: 2,
    episodeNum: 1,
    episodeId: `ep_${t}_1`,
    startedAt: t,
    updatedAt: t,

    startingCapital: capital,
    walletBalance: capital,
    equity: capital,
    peakEquity: capital,
    maxDrawdownPct: 0,
    realizedPnlEpisode: 0,

    positions: {},
    riskState: "normal",
    regime: "mixed_chop",
    generation: 1,

    aggression: {
      kellyFraction: cfg.v2.aggression.kellyFractionStart,
      leverageCap: cfg.v2.aggression.leverageStart,
      leverageCeiling: cfg.v2.aggression.leverageCeiling,
      unlockedLevel: 0,
    },

    goal: {
      target: cfg.v2.episode.goal.target,
      deadlineHours: cfg.v2.episode.goal.deadlineHours,
      startEquity: capital,
      startedAt: t,
    },

    importanceAccum: 0,
    closesSinceDeep: 0,
    lastDeepReflectTs: 0,
    cycles: 0,
    blownUp: false,

    lifetime: {
      episodes: 1,
      totalBlowups: 0,
      bestEpisodeReturnPct: 0,
      bestEquityEver: capital,
      careerStartedAt: t,
    },

    lastWorldDeepTs: 0,
    lastWorldRegime: "neutral",
  };
}

export function recordEquityPeak(state) {
  if (state.equity > state.peakEquity) state.peakEquity = state.equity;
  if (state.equity > state.lifetime.bestEquityEver) state.lifetime.bestEquityEver = state.equity;

  const dd = state.peakEquity > 0 ? (state.peakEquity - state.equity) / state.peakEquity : 0;
  if (dd > state.maxDrawdownPct) state.maxDrawdownPct = dd;

  return dd;
}

export function episodeEndReason(state, cfg, nowTs = now()) {
  if (state.equity <= cfg.v2.episode.blowupEquity) return "blowup";
  if (state.equity >= state.goal.target) return "goal";

  const hoursElapsed = (nowTs - state.startedAt) / 3600000;
  if (hoursElapsed >= cfg.v2.episode.maxHoursPerEpisode) return "time";

  return null;
}

export function finalizeEpisode(state, reason, extra = {}) {
  const t = now();
  const returnPct =
    state.startingCapital > 0 ? ((state.equity - state.startingCapital) / state.startingCapital) * 100 : 0;
  const durationHours = (t - state.startedAt) / 3600000;

  const record = {
    episodeNum: state.episodeNum,
    episodeId: state.episodeId,
    startedAt: state.startedAt,
    endedAt: t,
    durationHours,
    startingCapital: state.startingCapital,
    finalEquity: state.equity,
    peakEquity: state.peakEquity,
    returnPct,
    maxDrawdownPct: state.maxDrawdownPct,
    blownUp: reason === "blowup",
    endReason: reason,
    generation: state.generation,
    ...extra,
  };

  appendJSONL(V2.episodes, record);

  if (reason === "blowup") state.lifetime.totalBlowups += 1;
  if (returnPct > state.lifetime.bestEpisodeReturnPct) state.lifetime.bestEpisodeReturnPct = returnPct;
  if (state.equity > state.lifetime.bestEquityEver) state.lifetime.bestEquityEver = state.equity;

  return record;
}

export function nextEpisode(state, cfg) {
  const t = now();
  const capital = cfg.v2.startingCapital;

  state.episodeNum += 1;
  state.episodeId = `ep_${t}_${state.episodeNum}`;
  state.startedAt = t;
  state.updatedAt = t;

  state.startingCapital = capital;
  state.walletBalance = capital;
  state.equity = capital;
  state.peakEquity = capital;
  state.maxDrawdownPct = 0;
  state.realizedPnlEpisode = 0;

  state.positions = {};
  state.riskState = "normal";
  state.blownUp = false;

  state.goal = {
    target: cfg.v2.episode.goal.target,
    deadlineHours: cfg.v2.episode.goal.deadlineHours,
    startEquity: capital,
    startedAt: t,
  };

  state.lifetime.episodes += 1;

  // generation, aggression, and all learning files are untouched on purpose —
  // that memory carries forward across episodes, only the trading run resets.
  return state;
}

export function setGoal(state, target, deadlineHours) {
  state.goal = {
    target,
    deadlineHours,
    startEquity: state.equity,
    startedAt: now(),
  };
  return state;
}
