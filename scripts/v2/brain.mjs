// scripts/v2/brain.mjs — the evolution brain. Engine-side, zero AI tokens.
// Scores strategies, learns from wins AND losses, weighs memories by importance
// and recency, and only raises risk after real proof. Ideas borrowed from
// FinMem (importance-weighted memory) and ReasoningBank (lesson distillation).
import { V2, readJSON, writeJSON, readJSONL, appendJSONL, now, round, clamp } from "./store.mjs";
import { expectancyStats, profitFactor, mean, stdev, sha256 } from "../lib.mjs";

// ---------- 1) Importance map ----------
export const IMPORTANCE = {
  liquidation: 10,
  "capital-floor": 10,
  "stop-loss": 7,
  "episode-end": 6,
  "take-profit": 5,
  "trailing-stop": 4,
  "trend-flip": 3,
  "rsi2-reverted": 3,
  "manual-close": 3,
  "strategy-exit": 3,
};
const DEFAULT_IMPORTANCE = 2;
export function importanceFor(reasonTag) {
  return IMPORTANCE[reasonTag] ?? DEFAULT_IMPORTANCE;
}

// ---------- 2) Deflated Sharpe Ratio ----------
export function erf(x) {
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const t = 1 / (1 + p * x);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return sign * y;
}

export function normCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

// Acklam's algorithm for the inverse standard-normal CDF.
export function normInv(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const plow = 0.02425, phigh = 1 - plow;
  let q, r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
           ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= phigh) {
    q = p - 0.5;
    r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
           (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
             ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
}

export function skewness(rs) {
  const n = rs.length;
  if (n < 3) return 0;
  const m = mean(rs);
  const m2 = rs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
  const m3 = rs.reduce((a, x) => a + (x - m) ** 3, 0) / n;
  if (m2 === 0) return 0;
  return m3 / Math.pow(m2, 1.5);
}

export function kurtosis(rs) {
  const n = rs.length;
  if (n < 4) return 3; // default to normal (non-excess) kurtosis when data is too thin
  const m = mean(rs);
  const m2 = rs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
  const m4 = rs.reduce((a, x) => a + (x - m) ** 4, 0) / n;
  if (m2 === 0) return 3;
  return m4 / (m2 * m2);
}

export function deflatedSharpe(rs, nTrials) {
  const n = rs.length; if (n < 8) return { sr: 0, dsr: 0, sr0: 0, pass: false };
  const sd = stdev(rs); if (sd === 0) return { sr: 0, dsr: 0, sr0: 0, pass: false };
  const sr = mean(rs) / sd;
  const N = Math.max(2, nTrials || 2);
  const gamma = 0.5772156649;
  const emax = (1 - gamma) * normInv(1 - 1 / N) + gamma * normInv(1 - 1 / (N * Math.E));
  const varSR = 1 / (n - 1);
  const sr0 = Math.sqrt(varSR) * emax;
  const sk = skewness(rs), ku = kurtosis(rs);
  const denom = Math.sqrt(Math.max(1e-6, 1 - sk * sr + ((ku - 1) / 4) * sr * sr));
  const dsr = normCdf(((sr - sr0) * Math.sqrt(n - 1)) / denom);
  return { sr: round(sr, 3), dsr: round(dsr, 3), sr0: round(sr0, 3), pass: dsr > 0.95 };
}

// ---------- 3) Per-strategy fractional Kelly ----------
export function strategyKelly(s, rs) {
  const n = rs ? rs.length : 0;
  let base;
  if (n < 5) {
    base = s.backtest_failed ? 0.04 : 0.12;
  } else {
    const stats = expectancyStats(rs);
    const variance = stdev(rs) ** 2;
    base = variance > 0 ? 0.4 * clamp(stats.expectancyR / variance, 0, 1.5) : 0;
  }

  if (Number.isFinite(s.backtest_kelly)) {
    base = (base * n + s.backtest_kelly * 15) / (n + 15);
  }

  if (s.status === "probation") base *= 0.5;
  if (s.status === "retired") base = 0.02;

  return clamp(base, 0.02, 0.40);
}

// ---------- 4) Journal replay ----------
export function loadClosedV2(sinceTs = 0) {
  const lines = readJSONL(V2.journal, 6000);
  const pres = new Map();
  const closed = [];

  for (const rec of lines) {
    if (!rec || !rec.trade_id) continue;
    if (rec.type === "pre") {
      pres.set(rec.trade_id, rec);
    } else if (rec.type === "post") {
      const pre = pres.get(rec.trade_id);
      if (!pre) continue; // never fabricate context for a close we didn't see open
      const tsClose = rec.ts ?? now();
      if (tsClose < sinceTs) { pres.delete(rec.trade_id); continue; }
      closed.push({
        trade_id: rec.trade_id,
        symbol: pre.symbol,
        market: pre.market,
        strategy_id: pre.strategy_id,
        setup_tag: pre.setup_tag,
        regime: pre.regime,
        side: pre.side,
        exit_reason: rec.exit_reason,
        net_pnl: rec.net_pnl,
        realized_R: rec.realized_R,
        roi_on_margin: rec.roi_on_margin,
        ts_close: tsClose,
        hold_secs: pre.ts != null ? (tsClose - pre.ts) / 1000 : null,
      });
      pres.delete(rec.trade_id);
    }
  }
  return closed;
}

// ---------- Hash-chained audit log ----------
export function reflogAppend(entry) {
  const last = readJSONL(V2.reflog, 1);
  const prevHash = last.length ? last[0].hash : "genesis";
  const payload = { ...entry, prevHash };
  const hash = sha256(JSON.stringify(payload));
  appendJSONL(V2.reflog, { ...payload, hash });
  return hash;
}

// ---------- 5) Score strategies / lifecycle ----------
export function scoreStrategies() {
  const strategies = readJSON(V2.strategies) || [];
  const closed = loadClosedV2(0);
  const nTrials = strategies.length;
  const tNeed = 3.0 + 0.25 * (nTrials - 1);
  const changes = [];

  for (const s of strategies) {
    const rs = closed
      .filter((t) => t.strategy_id === s.id && Number.isFinite(t.realized_R))
      .map((t) => t.realized_R);

    const stats = expectancyStats(rs);
    const pf = profitFactor(rs);
    const dsr = deflatedSharpe(rs, nTrials);

    const recentRs = rs.slice(-30);
    const recentStats = expectancyStats(recentRs);
    const recentPf = profitFactor(recentRs);

    const prevStatus = s.status;
    let newStatus = prevStatus;

    if (prevStatus === "candidate") {
      if (
        stats.n >= 30 &&
        stats.wilsonLb > stats.breakevenWr &&
        pf >= 1.5 &&
        stats.sqn >= 1.5 &&
        stats.expectancyR > 0 &&
        stats.tStat > tNeed &&
        dsr.pass
      ) {
        newStatus = "active";
      }
    } else if (prevStatus === "active") {
      if (recentPf < 1.2 || recentStats.expectancyR < 0 || recentStats.sqn < 1.0) {
        newStatus = "probation";
      }
    } else if (prevStatus === "probation") {
      newStatus = recentPf >= 1.5 && recentStats.expectancyR > 0 ? "active" : "retired";
    }

    s.status = newStatus;
    s.n = stats.n;
    s.expectancy_R = round(stats.expectancyR, 4);
    s.win_rate = round(stats.winRate, 4);
    s.kelly = round(strategyKelly(s, rs), 4);
    s.pf = round(pf, 3);
    s.dsr = dsr.dsr;

    const statusBase = { retired: 0.05, probation: 0.10, candidate: 0.20, active: 0.30 }[newStatus] ?? 0.20;
    s.confidence = round(clamp(statusBase + dsr.dsr * 0.2, 0.02, 0.95), 4);

    if (newStatus !== prevStatus) {
      changes.push({ id: s.id, from: prevStatus, to: newStatus, n: stats.n, pf: round(pf, 3), dsr: dsr.dsr });
    }
  }

  writeJSON(V2.strategies, strategies);

  for (const chg of changes) {
    reflogAppend({ type: "lifecycle", ...chg, ts: now() });
  }

  return strategies;
}

// ---------- 6) ReasoningBank memory ----------
export function addMemory(mem) {
  appendJSONL(V2.memory, { ts: now(), ...mem });
}

export function distillEpisodeLessons(state, rec, closedThisEp) {
  if (!closedThisEp || closedThisEp.length === 0) {
    addMemory({
      kind: "note",
      importance: 4,
      regime: state.regime,
      text: "No trades fired this episode. Entry gates may be too strict for the conditions seen — consider broadening them.",
    });
    return;
  }

  const groups = new Map();
  for (const t of closedThisEp) {
    const key = `${t.strategy_id}|${t.regime}`;
    if (!groups.has(key)) groups.set(key, { strategy_id: t.strategy_id, regime: t.regime, trades: [], totalR: 0 });
    const g = groups.get(key);
    g.trades.push(t);
    g.totalR += Number.isFinite(t.realized_R) ? t.realized_R : 0;
  }
  const groupList = [...groups.values()];

  if ((rec.endReason === "blowup" || rec.blownUp) && groupList.length) {
    const worst = groupList.reduce((a, b) => (b.totalR < a.totalR ? b : a), groupList[0]);
    addMemory({
      kind: "blowup",
      importance: 10,
      regime: worst.regime,
      strategy_id: worst.strategy_id,
      text: `Episode ${rec.episodeId} blew up. Strategy "${worst.strategy_id}" in regime "${worst.regime}" lost ${round(worst.totalR, 2)}R across ${worst.trades.length} trade(s). Corrective: cut its size or pause it in this regime.`,
    });
  }

  const losers = groupList.filter((g) => g.totalR < 0);
  if (losers.length) {
    const worstLoss = losers.reduce((a, b) => (b.totalR < a.totalR ? b : a), losers[0]);
    addMemory({
      kind: "loss",
      importance: 7,
      regime: worstLoss.regime,
      strategy_id: worstLoss.strategy_id,
      text: `Strategy "${worstLoss.strategy_id}" in regime "${worstLoss.regime}" was the worst losing group this episode: ${round(worstLoss.totalR, 2)}R over ${worstLoss.trades.length} trade(s).`,
    });
  }

  const winners = groupList.filter((g) => g.totalR > 0);
  if (winners.length) {
    const bestWin = winners.reduce((a, b) => (b.totalR > a.totalR ? b : a), winners[0]);
    addMemory({
      kind: "win",
      importance: 5,
      regime: bestWin.regime,
      strategy_id: bestWin.strategy_id,
      text: `Strategy "${bestWin.strategy_id}" in regime "${bestWin.regime}" was the best winning group this episode: +${round(bestWin.totalR, 2)}R over ${bestWin.trades.length} trade(s).`,
    });
  }
}

export function retrieveLessons(regime, k = 4) {
  const mems = readJSONL(V2.memory, 500);
  const nowTs = now();
  const scored = mems.map((m) => {
    const ageDays = Math.max(0, (nowTs - (m.ts ?? nowTs)) / 86400000);
    const recency = Math.pow(0.95, ageDays);
    const relevance = m.regime === regime ? 1 : 0.4;
    const importance = Number.isFinite(m.importance) ? m.importance : DEFAULT_IMPORTANCE;
    return { ...m, score: importance * recency * relevance };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}

// ---------- 7) Episode-end learning ----------
export function onEpisodeEnd(state, rec, cfg) {
  scoreStrategies();

  const closedThisEp = loadClosedV2(rec.startedAt).filter((t) => t.ts_close <= rec.endedAt);
  distillEpisodeLessons(state, rec, closedThisEp);

  const rs = closedThisEp.map((t) => t.realized_R).filter(Number.isFinite);
  const edge = rs.length ? mean(rs) : 0;

  const V = cfg.v2;
  const survivedWell = rec.endReason === "goal" || (rec.endReason === "time" && rec.finalEquity > rec.startingCapital);

  if (survivedWell && edge > 0) {
    state.aggression.unlockedLevel += 1;
    state.aggression.kellyFraction = clamp(
      state.aggression.kellyFraction + 0.07 * clamp(edge, 0.2, 1.2),
      V.aggression.kellyFractionStart,
      V.aggression.kellyFractionMax
    );
  } else if (rec.endReason === "blowup") {
    state.aggression.unlockedLevel -= 1;
    state.aggression.kellyFraction = clamp(
      state.aggression.kellyFraction - 0.03,
      V.aggression.kellyFractionStart * 0.3,
      V.aggression.kellyFractionMax
    );
  }

  state.aggression.unlockedLevel = Math.max(0, state.aggression.unlockedLevel);
  state.aggression.leverageCap = clamp(
    V.aggression.leverageStart + state.aggression.unlockedLevel * V.aggression.earnItUnlockStep,
    V.aggression.leverageStart,
    V.aggression.leverageCeiling
  );

  state.generation += 1;

  const note =
    survivedWell && edge > 0
      ? `Generation ${state.generation}: episode ${rec.episodeNum} ended in "${rec.endReason}" with a positive edge (${round(edge, 3)}R avg). Earned more rope — leverage cap now ${round(state.aggression.leverageCap, 1)}x.`
      : rec.endReason === "blowup"
      ? `Generation ${state.generation}: episode ${rec.episodeNum} blew up. Pulled in the reins — leverage cap now ${round(state.aggression.leverageCap, 1)}x.`
      : `Generation ${state.generation}: episode ${rec.episodeNum} ended in "${rec.endReason}" with no clear edge (${round(edge, 3)}R avg). Holding steady at ${round(state.aggression.leverageCap, 1)}x.`;

  appendJSONL(V2.generations, {
    generation: state.generation,
    episodeNum: rec.episodeNum,
    endReason: rec.endReason,
    edge: round(edge, 4),
    unlockedLevel: state.aggression.unlockedLevel,
    kellyFraction: round(state.aggression.kellyFraction, 4),
    leverageCap: round(state.aggression.leverageCap, 2),
    note,
    ts: now(),
  });

  reflogAppend({ type: "generation", generation: state.generation, note, ts: now() });

  return state;
}

// ---------- 8) Live earn-it dial between runs ----------
export function evolveTick(state, cfg) {
  const closed = loadClosedV2(state.startedAt);
  if (closed.length < 4) return state;

  const rs = closed.map((t) => t.realized_R).filter(Number.isFinite).slice(-25);
  if (!rs.length) return state;
  const edge = mean(rs);

  const V = cfg.v2;
  const ddFrac = state.maxDrawdownPct ?? 0; // fraction, e.g. 0.15 = 15%
  const prevLevel = state.aggression.unlockedLevel;

  if (edge > 0.05 && state.equity > state.startingCapital && ddFrac < 0.15) {
    state.aggression.unlockedLevel += 1;
    state.aggression.kellyFraction = clamp(state.aggression.kellyFraction + 0.02, V.aggression.kellyFractionStart, V.aggression.kellyFractionMax);
  } else if (edge < -0.05 || ddFrac >= 0.18) {
    state.aggression.unlockedLevel -= 1;
    state.aggression.kellyFraction = clamp(state.aggression.kellyFraction - 0.02, V.aggression.kellyFractionStart * 0.3, V.aggression.kellyFractionMax);
  }

  state.aggression.unlockedLevel = Math.max(0, state.aggression.unlockedLevel);
  state.aggression.leverageCap = clamp(
    V.aggression.leverageStart + state.aggression.unlockedLevel * V.aggression.earnItUnlockStep,
    V.aggression.leverageStart,
    V.aggression.leverageCeiling
  );

  if (state.aggression.unlockedLevel !== prevLevel) {
    reflogAppend({
      type: "evolveTick",
      from: prevLevel,
      to: state.aggression.unlockedLevel,
      edge: round(edge, 4),
      drawdown: round(ddFrac, 4),
      leverageCap: round(state.aggression.leverageCap, 2),
      ts: now(),
    });
  }

  return state;
}

// ---------- 9) Dashboard digest + misc ----------
export function buildBrainV2(state, regimeStr) {
  const strategies = readJSON(V2.strategies) || [];
  const activeCount = strategies.filter((s) => s.status === "active").length;
  const avoidList = strategies
    .filter((s) => s.status === "retired" || s.status === "probation")
    .map((s) => ({ id: s.id, status: s.status }));
  const lessons = retrieveLessons(regimeStr, 4);
  const recentGenerations = readJSONL(V2.generations, 10);

  return {
    generation: state.generation,
    episode: { num: state.episodeNum, id: state.episodeId },
    regime: regimeStr,
    aggression: state.aggression,
    importance: IMPORTANCE,
    lifetime: state.lifetime,
    strategies,
    activeCount,
    avoidList,
    lessons,
    recentGenerations,
  };
}

export function onClose(state, pos, reasonTag) {
  const imp = importanceFor(reasonTag);
  state.importanceAccum = (state.importanceAccum || 0) + imp;
  state.closesSinceDeep = (state.closesSinceDeep || 0) + 1;
  return imp;
}

export function collectWorldV2() {
  return readJSON(V2.world, null);
}
