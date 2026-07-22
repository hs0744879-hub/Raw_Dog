// scripts/v2/strategies.mjs — the strategy library.
// Deterministic rules only, ZERO AI tokens. Reads enriched quotes, emits
// open/close orders that fill on the NEXT tick — never looks into the future.
import { V2, readJSON, writeJSON, now, clamp } from "./store.mjs";
import { rsi, sma } from "../lib.mjs";

export const SEED_STRATEGIES = [
  { id: "tsmom", name: "Time-series momentum", setup_tag: "momentum", markets: ["crypto", "us", "india"],
    text: "Long when the 28-day trend is up (price > 200-SMA); short when down. Fast-resolving version for active trading.",
    status: "candidate", baseLev: 12, stopPct: 0.05, targetPct: 0.10 },
  { id: "donchian", name: "Donchian breakout", setup_tag: "breakout", markets: ["crypto", "us", "india"],
    text: "Long a 20-day high breakout above the 200-SMA; short the 20-day breakdown below it. Turtle-style trend following.",
    status: "candidate", baseLev: 12, stopPct: 0.05, targetPct: 0.08 },
  { id: "rsi2dip", name: "RSI-2 dip (Connors)", setup_tag: "mean-reversion", markets: ["crypto", "us", "india"],
    text: "Buy 2-day oversold ONLY in an uptrend (RSI2<10 & price>200-SMA); short overbought in a downtrend.",
    status: "candidate", baseLev: 10, stopPct: 0.05, targetPct: 0.06 },
  { id: "mom_trend", name: "Momentum + trend", setup_tag: "trend", markets: ["crypto", "us", "india"],
    text: "Long strong 28-day momentum above the 200-SMA; ride the trailing exit.",
    status: "candidate", baseLev: 10, stopPct: 0.05, targetPct: 0.08 },
  { id: "orb", name: "Opening-range breakout", setup_tag: "orb", markets: ["us"],
    text: "Trade the break of the first 30m session range at the US open (live-only).",
    status: "candidate", baseLev: 5, stopPct: 0.016, targetPct: 0.028 },
  { id: "ibreakout", name: "Intraday breakout (discovered)", setup_tag: "breakout-15m", markets: ["crypto"],
    text: "15-minute breakout of the prior ~12h range (48 bars). Tight 1.5% stop, 8% target. Forward-test only.",
    status: "candidate", baseLev: 15, stopPct: 0.015, targetPct: 0.08, intraday: true },
];

export function ensureStrategies() {
  const existing = readJSON(V2.strategies, null);
  const learnedDefaults = () => ({ n: 0, expectancy_R: 0, win_rate: 0, kelly: 0.12, confidence: 0.2 });

  if (!existing || !Array.isArray(existing) || existing.length === 0) {
    const seeded = SEED_STRATEGIES.map((s) => ({ ...s, ...learnedDefaults() }));
    writeJSON(V2.strategies, seeded);
    return seeded;
  }

  const byId = new Map(existing.map((s) => [s.id, s]));
  let changed = false;
  for (const seed of SEED_STRATEGIES) {
    if (!byId.has(seed.id)) {
      byId.set(seed.id, { ...seed, ...learnedDefaults() });
      changed = true;
    }
  }
  const merged = [...byId.values()];
  if (changed) writeJSON(V2.strategies, merged);
  return merged;
}

// retN(c,n): the n-bar return ending at the last close, vs the close n+1 bars back.
function retN(c, n) {
  const last = c.length - 1;
  const idx = last - 1 - n;
  if (idx < 0) return null;
  return c[last] / c[idx] - 1;
}

// ---------- Signal functions ----------
export function sigTsmom(q, strat) {
  const c = q.closes;
  if (!c || c.length < 30) return null;
  const r28 = retN(c, 28);
  if (r28 == null) return null;
  const s200 = sma(c, 200);
  const price = q.price;

  if (r28 > 0.03 && (!s200 || price > s200)) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.62, reason: `tsmom: 28d return ${(r28 * 100).toFixed(1)}% up` };
  }
  if (r28 < -0.03 && (!s200 || price < s200)) {
    return { side: "short", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.55, reason: `tsmom: 28d return ${(r28 * 100).toFixed(1)}% down` };
  }
  return null;
}

export function sigDonchian(q, strat) {
  const c = q.closes;
  if (!c || c.length < 25) return null;
  const window = c.slice(-21, -1); // prior 20 closes, excluding the latest
  if (window.length < 20) return null;
  const hi = Math.max(...window);
  const lo = Math.min(...window);
  const s200 = sma(c, 200);
  const price = q.price;

  if (price > hi && (!s200 || price > s200)) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.6, reason: `donchian: broke 20d high ${hi.toFixed(2)}` };
  }
  if (price < lo && (!s200 || price < s200)) {
    return { side: "short", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.55, reason: `donchian: broke 20d low ${lo.toFixed(2)}` };
  }
  return null;
}

export function sigRsi2dip(q, strat) {
  const c = q.closes;
  if (!c || c.length < 210) return null;
  const r2 = rsi(c, 2);
  const s200 = sma(c, 200);
  if (r2 == null || s200 == null) return null;
  const price = q.price;

  if (r2 < 10 && price > s200) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.6, reason: `rsi2dip: RSI2=${r2.toFixed(1)} oversold in uptrend` };
  }
  if (r2 > 90 && price < s200) {
    return { side: "short", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.55, reason: `rsi2dip: RSI2=${r2.toFixed(1)} overbought in downtrend` };
  }
  return null;
}

export function sigMomTrend(q, strat) {
  const c = q.closes;
  if (!c || c.length < 30) return null;
  const s200 = sma(c, 200);
  const r28 = retN(c, 28);
  if (r28 == null) return null;
  const price = q.price;

  if ((!s200 || price > s200) && r28 > 0.05 && q.mom > 1 && q.rsi < 78) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.55, reason: `mom_trend: 28d return ${(r28 * 100).toFixed(1)}%, mom=${q.mom}, rsi=${q.rsi}` };
  }
  return null;
}

// ORB needs to remember each symbol's opening range across ticks — kept in
// module memory, not on disk, since it only matters for the live session.
const orbState = new Map();

export function sigOrb(q, strat) {
  if (q.market !== "us") return null;
  if (!q.sessionStart || !isFinite(q.sessionStart)) return null;

  const t = now();
  let st = orbState.get(q.symbol);
  if (!st || st.sessionStart !== q.sessionStart) {
    const lateBy = t - q.sessionStart;
    const withinWindow = lateBy >= -60000 && lateBy <= 5 * 60000; // began watching within ~5 min of the real open
    st = {
      sessionStart: q.sessionStart,
      watching: withinWindow,
      orHi: withinWindow ? q.price : null,
      orLo: withinWindow ? q.price : null,
      rangeReady: false,
    };
    orbState.set(q.symbol, st);
  }
  if (!st.watching) return null;

  const minutesSinceOpen = (t - st.sessionStart) / 60000;
  if (minutesSinceOpen < 30) {
    if (st.orHi == null || q.price > st.orHi) st.orHi = q.price;
    if (st.orLo == null || q.price < st.orLo) st.orLo = q.price;
    return null; // range is still forming
  }
  st.rangeReady = true;

  if (q.price > st.orHi) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.55, reason: `orb: broke opening range high ${st.orHi.toFixed(2)}` };
  }
  if (q.price < st.orLo) {
    return { side: "short", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.5, reason: `orb: broke opening range low ${st.orLo.toFixed(2)}` };
  }
  return null;
}

export function sigBreakoutIntraday(q, strat) {
  if (q.market !== "crypto") return null;
  const c = q.closesIntraday;
  if (!c || c.length < 49) return null; // need 48 prior 15m bars + the latest
  const i = c.length - 1;
  const window = c.slice(i - 48, i);
  if (window.length < 48) return null;
  const hi = Math.max(...window);
  const lo = Math.min(...window);
  const close = c[i];

  if (close > hi) {
    return { side: "long", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.5, reason: `ibreakout: 15m close broke ~12h high ${hi.toFixed(2)}` };
  }
  if (close < lo) {
    return { side: "short", baseLev: strat.baseLev, stopPct: strat.stopPct, targetPct: strat.targetPct,
      confidence: 0.5, reason: `ibreakout: 15m close broke ~12h low ${lo.toFixed(2)}` };
  }
  return null;
}

const SIGNAL_FNS = {
  tsmom: sigTsmom,
  donchian: sigDonchian,
  rsi2dip: sigRsi2dip,
  mom_trend: sigMomTrend,
  orb: sigOrb,
  ibreakout: sigBreakoutIntraday,
};

// ---------- Exit logic ----------
export function strategyExit(pos, q, regime) {
  const c = q.closes;
  if (!c || c.length < 3) return null;
  const price = q.price;

  if (pos.strategy_id === "rsi2dip") {
    const r2 = rsi(c, 2);
    if (r2 == null) return null;
    if (pos.side === "long" && r2 >= 65) return { reason: `rsi2dip exit: RSI2=${r2.toFixed(1)} crossed back up` };
    if (pos.side === "short" && r2 <= 35) return { reason: `rsi2dip exit: RSI2=${r2.toFixed(1)} crossed back down` };
    return null;
  }

  if (pos.strategy_id === "donchian") {
    if (c.length < 11) return null;
    const window = c.slice(-11, -1); // prior 10 closes, excluding the latest
    if (window.length < 10) return null;
    const hi = Math.max(...window);
    const lo = Math.min(...window);
    if (pos.side === "long" && price < lo) return { reason: `donchian exit: broke 10d low ${lo.toFixed(2)}` };
    if (pos.side === "short" && price > hi) return { reason: `donchian exit: broke 10d high ${hi.toFixed(2)}` };
    return null;
  }

  if (pos.strategy_id === "tsmom" || pos.strategy_id === "mom_trend") {
    if (c.length < 30) return null;
    const r28 = retN(c, 28);
    if (r28 == null) return null;
    if (pos.side === "long" && r28 < 0) return { reason: `${pos.strategy_id} exit: 28d return flipped negative` };
    if (pos.side === "short" && r28 > 0) return { reason: `${pos.strategy_id} exit: 28d return flipped positive` };
    return null;
  }

  return null;
}

// ---------- Dispatcher ----------
const cooldowns = new Map();
const COOLDOWN_MS = 2 * 60 * 1000;

export function runStrategies(state, eq, cfg, histCache = {}) {
  const orders = [];
  const strategies = ensureStrategies();
  const liveStrategies = strategies.filter((s) => s.status !== "retired");
  const nowTs = now();
  const maxPositions = cfg?.v2?.strategies?.maxConcurrentPositions ?? 10;
  const staleMs = Math.max(cfg?.loopSeconds ?? 60, 60) * 5000;

  function buildQuote(symbol) {
    const live = eq[symbol];
    if (!live || live.ok === false) return null;
    return { ...live, closes: histCache[symbol] || live.closes || [] };
  }

  // 1) exits on every open position
  for (const symbol of Object.keys(state.positions)) {
    const pos = state.positions[symbol];
    const q = buildQuote(symbol);
    if (!q) continue; // never act on missing data
    if (q.ts && nowTs - q.ts > staleMs) continue; // never act on stale data

    const ext = strategyExit(pos, q, state.regime);
    if (ext) {
      orders.push({ op: "close", symbol, side: pos.side, reason: ext.reason, trade_id: pos.trade_id });
    }
  }

  // 2) entries
  let openCount = Object.keys(state.positions).length;
  for (const symbol of Object.keys(eq)) {
    if (openCount >= maxPositions) break;
    if (state.positions[symbol]) continue; // one position per symbol

    const untilTs = cooldowns.get(symbol);
    if (untilTs && nowTs < untilTs) continue; // re-entry cooldown

    const q = buildQuote(symbol);
    if (!q) continue; // never act on missing data
    if (q.ts && nowTs - q.ts > staleMs) continue; // never act on stale data
    if (q.marketOpen === false) continue; // market closed
    if (cfg?.v2?.leverage?.[q.market]?.enabled === false) continue; // market disabled

    let best = null;
    let bestStrat = null;
    for (const strat of liveStrategies) {
      if (!strat.markets.includes(q.market)) continue;
      const sigFn = SIGNAL_FNS[strat.id];
      if (!sigFn) continue;
      const sig = sigFn(q, strat);
      if (!sig) continue;
      const score = sig.confidence * (0.5 + (strat.confidence ?? 0.2));
      if (!best || score > best.score) {
        best = { ...sig, score };
        bestStrat = strat;
      }
    }
    if (!best || !bestStrat) continue;

    const tradeId = `${symbol}_${bestStrat.id}_${nowTs}_${Math.random().toString(36).slice(2, 8)}`;
    orders.push({
      op: "open",
      symbol,
      side: best.side,
      leverage: clamp(best.baseLev, 1, state.aggression.leverageCap),
      strategy_id: bestStrat.id,
      setup_tag: bestStrat.setup_tag,
      stopPct: best.stopPct,
      targetPct: best.targetPct,
      confidence: best.score,
      reason: best.reason,
      trade_id: tradeId,
      sizePct: null,
    });
    cooldowns.set(symbol, nowTs + COOLDOWN_MS);
    openCount += 1;
  }

  return orders;
}
