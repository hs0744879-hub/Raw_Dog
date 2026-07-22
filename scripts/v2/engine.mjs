// scripts/v2/engine.mjs — the always-on loop. Zero AI tokens.
// The immutable core is HONESTY: next-tick fills, mark-price liquidation,
// real fees, funding, and slippage. It never rounds a loss away.
import { pathToFileURL } from "node:url";
import { V2, readJSON, writeJSON, appendJSONL, readJSONL, now, iso, round, clamp, log } from "./store.mjs";
import { loadConfig, fetchQuote, fetchFx, fetchHistory, indicators, regime } from "../lib.mjs";
import * as P from "./perp.mjs";
import { recordEquityPeak, episodeEndReason, finalizeEpisode, nextEpisode } from "./episode.mjs";
import { runStrategies } from "./strategies.mjs";
import { sizeOrder } from "./sizing.mjs";
import { onEpisodeEnd, onClose, buildBrainV2, scoreStrategies, evolveTick } from "./brain.mjs";
import { collectWorld } from "./world.mjs";

const ONCE = process.argv.includes("--once");

// ---------- Step 1: prices + history ----------
async function refreshPrices(cfg) {
  const priceStore = readJSON(V2.prices, null) || { quotes: {}, history: {}, intraday: {} };

  const symbols = [...new Set([...cfg.watchlist.map((w) => w.symbol), ...cfg.indices.map((x) => x.symbol)])];
  const results = await Promise.allSettled(symbols.map((s) => fetchQuote(s)));

  const quotes = {};
  results.forEach((r, i) => {
    const sym = symbols[i];
    if (r.status === "fulfilled" && r.value.ok) {
      quotes[sym] = { ...r.value, stale: false, ts: now() };
      priceStore.quotes[sym] = quotes[sym];
    } else {
      const prev = priceStore.quotes[sym];
      quotes[sym] = prev ? { ...prev, stale: true } : { symbol: sym, ok: false, stale: true, ts: now() };
    }
  });

  const marketOf = {};
  for (const w of cfg.watchlist) marketOf[w.symbol] = w.market;

  const HIST_TTL = (cfg.historyRefreshMinutes ?? 20) * 60000;
  const INTRADAY_TTL = 10 * 60000;
  const nowTs = now();

  const histTasks = symbols.map(async (sym) => {
    const histEntry = priceStore.history[sym];
    if (!histEntry || nowTs - (histEntry.lastRefresh ?? 0) >= HIST_TTL) {
      try {
        const closes = await fetchHistory(sym, "1y", "1d");
        if (closes && closes.length) priceStore.history[sym] = { closes, lastRefresh: nowTs };
      } catch {
        // keep whatever we already had cached — never fabricate history
      }
    }
    if (marketOf[sym] === "crypto") {
      const intraEntry = priceStore.intraday[sym];
      if (!intraEntry || nowTs - (intraEntry.lastRefresh ?? 0) >= INTRADAY_TTL) {
        try {
          const closes = await fetchHistory(sym, "5d", "15m");
          if (closes && closes.length) priceStore.intraday[sym] = { closes, lastRefresh: nowTs };
        } catch {
          // keep whatever we already had cached
        }
      }
    }
  });
  await Promise.allSettled(histTasks);

  let fx = 83.0;
  try {
    fx = await fetchFx();
  } catch {
    // keep the honest fallback baked into fetchFx already
  }
  priceStore.fx = { rate: fx, ts: nowTs };

  writeJSON(V2.prices, priceStore);
  return { priceStore, quotes, fx };
}

// ---------- Step 2: enriched quotes + regime ----------
function buildEnrichedQuotes(cfg, priceStore, quotes, fx) {
  const eq = {};

  for (const w of cfg.watchlist) {
    const sym = w.symbol;
    const q = quotes[sym];
    const isIndia = w.market === "india";
    const rawCloses = priceStore.history[sym]?.closes || [];
    const closes = isIndia ? rawCloses.map((c) => c / fx) : rawCloses;
    const ind = indicators(closes);

    const rawPrice = q?.ok !== false ? q?.price ?? null : null;
    const price = rawPrice != null && isIndia ? rawPrice / fx : rawPrice;

    eq[sym] = {
      symbol: sym,
      name: w.name,
      market: w.market,
      price,
      priceNative: rawPrice,
      changePct: q?.changePct ?? null,
      marketState: q?.marketState ?? "UNKNOWN",
      marketOpen: undefined, // no reliable open/closed signal yet — never fabricate one
      sessionStart: q?.sessionStart ?? null,
      ok: price != null,
      stale: !!q?.stale,
      ts: q?.ts ?? now(),
      closes,
      closesIntraday: w.market === "crypto" ? priceStore.intraday[sym]?.closes || [] : undefined,
      sma20: ind.sma20,
      sma50: ind.sma50,
      rsi: ind.rsi,
      mom: ind.mom,
      trend: ind.trend,
      bias: ind.bias,
    };
  }

  function trendRsiFor(sym) {
    if (eq[sym]) return { trend: eq[sym].trend, rsi: eq[sym].rsi };
    const closes = priceStore.history[sym]?.closes || [];
    const ind = indicators(closes);
    return { trend: ind.trend, rsi: ind.rsi };
  }

  const regimeQuotes = {
    "BTC-USD": trendRsiFor("BTC-USD"),
    "^GSPC": trendRsiFor("^GSPC"),
    "^NSEI": trendRsiFor("^NSEI"),
  };

  return { eq, regimeQuotes };
}

// ---------- Position open/close ----------
function canOpenMore(state, cfg) {
  const max = cfg.v2.strategies.maxConcurrentPositions ?? 10;
  return Object.keys(state.positions).length < max;
}

function openPositionFromOrder(state, order, eq, cfg) {
  const symbol = order.symbol;
  const w = cfg.watchlist.find((x) => x.symbol === symbol);
  const market = w?.market || "crypto";
  const tiers = cfg.v2.maintenanceTiers[market] || cfg.v2.maintenanceTiers.crypto;
  const q = eq[symbol];
  if (!q || !q.ok || q.price == null) return null; // never open on missing data
  if (!(order.marginUsd > 0)) return null; // sizing found nothing tradable

  const minNotional = cfg.v2.strategies.minNotionalUsd ?? 0;
  if (order.marginUsd * order.leverage < minNotional) return null; // too small to be a real position, decline it honestly

  const slipFrac = cfg.slippage[market] ?? 0.001;
  const entryFillPx = P.fillPrice(q.price, order.side, 0, slipFrac);

  const pos = P.openPosition({
    symbol,
    market,
    side: order.side,
    entryMark: entryFillPx,
    margin: order.marginUsd,
    leverage: order.leverage,
    tiers,
    meta: { strategy_id: order.strategy_id, setup_tag: order.setup_tag, reason: order.reason, confidence: order.confidence },
  });
  pos.trade_id = order.trade_id;
  pos.strategy_id = order.strategy_id;
  pos.setup_tag = order.setup_tag;
  pos.stopPct = order.stopPct;
  pos.targetPct = order.targetPct;
  pos.mark = entryFillPx;

  const entryFee = P.tradeFee(pos.notional, cfg.v2.perpFees.taker);
  pos.feesPaid = entryFee;

  state.walletBalance -= pos.isolatedMargin + entryFee;

  appendJSONL(V2.journal, {
    type: "pre",
    trade_id: pos.trade_id,
    symbol,
    market,
    strategy_id: order.strategy_id,
    setup_tag: order.setup_tag,
    regime: state.regime,
    side: order.side,
    ts: now(),
    entryPrice: entryFillPx,
    leverage: order.leverage,
    marginUsd: order.marginUsd,
  });

  appendJSONL(V2.trades, {
    trade_id: pos.trade_id,
    symbol,
    market,
    side: order.side,
    op: "open",
    qty: pos.qty,
    price: round(entryFillPx, 6),
    fee: round(entryFee, 4),
    leverage: order.leverage,
    ts: now(),
  });

  state.positions[symbol] = pos;
  return pos;
}

function closePosition(state, symbol, pos, exitPriceRaw, reason, cfg) {
  const closeSide = pos.side === "long" ? "short" : "long"; // closing direction is opposite the position
  const slipFrac = cfg.slippage[pos.market] ?? 0.001;
  const fillPx = P.fillPrice(exitPriceRaw, closeSide, 0, slipFrac);

  const uPnlAtFill = P.unrealizedPnl(pos.side, pos.entryPrice, fillPx, pos.qty);
  const closeNotional = Math.abs(pos.qty * fillPx);
  const closeFee = P.tradeFee(closeNotional, cfg.v2.perpFees.taker);
  pos.feesPaid += closeFee;

  const netPnl = uPnlAtFill - pos.feesPaid + pos.fundingAccrued;

  state.walletBalance += pos.isolatedMargin + uPnlAtFill - closeFee;
  state.realizedPnlEpisode += netPnl;

  const riskUsd = pos.notional * (pos.stopPct || 0.05);
  const realized_R = riskUsd > 0 ? netPnl / riskUsd : 0;
  const roi_on_margin = pos.isolatedMargin > 0 ? netPnl / pos.isolatedMargin : 0;

  appendJSONL(V2.journal, {
    type: "post",
    trade_id: pos.trade_id,
    exit_reason: reason,
    exit_price: round(fillPx, 6),
    net_pnl: round(netPnl, 4),
    realized_R: round(realized_R, 4),
    roi_on_margin: round(roi_on_margin, 4),
    ts: now(),
  });

  appendJSONL(V2.trades, {
    trade_id: pos.trade_id,
    symbol,
    market: pos.market,
    side: pos.side,
    op: "close",
    qty: pos.qty,
    price: round(fillPx, 6),
    fee: round(closeFee, 4),
    reason,
    net_pnl: round(netPnl, 4),
    ts: now(),
  });

  onClose(state, pos, reason);
  delete state.positions[symbol];
  return { netPnl, realized_R };
}

// ---------- Step 3: mark, funding, exits ----------
function checkExit(pos, mark, cfg) {
  if (P.isLiquidated(pos.side, mark, pos.liqPrice)) {
    return { reason: "liquidation", exitPrice: pos.liqPrice };
  }

  const uPnl = P.unrealizedPnl(pos.side, pos.entryPrice, mark, pos.qty);
  const priceRoi = pos.notional > 0 ? uPnl / pos.notional : 0;

  if (priceRoi <= -pos.stopPct) return { reason: "stop-loss", exitPrice: mark };
  if (priceRoi >= pos.targetPct) return { reason: "take-profit", exitPrice: mark };

  const holdHours = (now() - pos.openedAt) / 3600000;
  if (holdHours >= (cfg.v2.aggression.maxHoldHours ?? 4)) return { reason: "time-stop", exitPrice: mark };

  if (uPnl > pos.peakUPnl) pos.peakUPnl = uPnl;
  const peakRoi = pos.notional > 0 ? pos.peakUPnl / pos.notional : 0;
  const A = cfg.v2.aggression;
  if (peakRoi >= (A.trailActivateRoi ?? 0.5) && peakRoi - priceRoi >= (A.trailGiveRoi ?? 0.25)) {
    return { reason: "trailing-stop", exitPrice: mark };
  }
  return null;
}

function markAndManage(state, eq, cfg, closeLog) {
  const alpha = cfg.v2.markEmaAlpha ?? 0.25;

  for (const symbol of Object.keys(state.positions)) {
    const pos = state.positions[symbol];
    const q = eq[symbol];
    const livePrice = q && q.ok && q.price != null ? q.price : null;

    if (livePrice != null) {
      pos.mark = P.emaUpdate(pos.mark, livePrice, alpha);
    } // else: keep the last mark — never fabricate a new one

    if (pos.market === "crypto" && cfg.v2.leverage.crypto.funding) {
      const crossed = P.crossedFundingTimestamps(pos.lastFundingTs, now(), cfg.v2.fundingHoursUTC);
      if (crossed.length) {
        const fundingRate = state.fundingRate ?? 0;
        for (const _ts of crossed) {
          const payment = P.fundingPayment(pos.notional, fundingRate, pos.side);
          pos.isolatedMargin += payment;
          pos.fundingAccrued += payment;
        }
        pos.lastFundingTs = now();
      }
    }

    const exit = checkExit(pos, pos.mark, cfg);
    if (exit) {
      closePosition(state, symbol, pos, exit.exitPrice, exit.reason, cfg);
      closeLog.push(symbol);
    }
  }
}

function recomputeEquity(state) {
  let equity = state.walletBalance;
  for (const symbol of Object.keys(state.positions)) {
    const pos = state.positions[symbol];
    const uPnl = P.unrealizedPnl(pos.side, pos.entryPrice, pos.mark, pos.qty);
    equity += pos.isolatedMargin + uPnl;
  }
  state.equity = equity;
  return equity;
}

// ---------- Step 5 & 6: order execution ----------
function executeOrder(state, order, eq, cfg, closeLog) {
  if (order.op === "close") {
    const pos = state.positions[order.symbol];
    if (!pos) return;
    const q = eq[order.symbol];
    const exitPrice = q?.ok && q.price != null ? q.price : pos.mark;
    closePosition(state, order.symbol, pos, exitPrice, order.reason || "strategy-exit", cfg);
    closeLog.push(order.symbol);
  } else if (order.op === "open") {
    if (!canOpenMore(state, cfg)) return;
    if (state.positions[order.symbol]) return; // one position per symbol
    const sized = sizeOrder(state, order, eq, cfg);
    openPositionFromOrder(state, sized, eq, cfg);
  }
}

// ---------- Step 8: publish ----------
function publishSignals(state, eq, cfg, worldDigest) {
  const nowTs = now();

  const positions = Object.keys(state.positions).map((symbol) => {
    const pos = state.positions[symbol];
    const w = cfg.watchlist.find((x) => x.symbol === symbol);
    const uPnl = P.unrealizedPnl(pos.side, pos.entryPrice, pos.mark, pos.qty);
    return {
      symbol,
      name: w?.name ?? symbol,
      market: pos.market,
      side: pos.side,
      leverage: pos.leverage,
      notional: round(pos.notional, 2),
      margin: round(pos.isolatedMargin, 2),
      entry: pos.entryPrice,
      mark: pos.mark,
      liqPrice: pos.liqPrice,
      uPnl: round(uPnl, 2),
      roiPct: pos.notional > 0 ? round((uPnl / pos.notional) * 100, 2) : 0,
      fundingAccrued: round(pos.fundingAccrued, 4),
      setup_tag: pos.setup_tag,
      strategy_id: pos.strategy_id,
      stopPct: pos.stopPct,
      targetPct: pos.targetPct,
      reason: pos.openMeta?.reason ?? null,
    };
  });

  const investedNotional = positions.reduce((a, p) => a + Math.abs(p.notional), 0);
  const grossLeverage = state.equity > 0 ? investedNotional / state.equity : 0;

  const watch = cfg.watchlist.map((w) => ({
    symbol: w.symbol,
    name: w.name,
    market: w.market,
    icon: w.icon,
    price: eq[w.symbol]?.price ?? null,
    changePct: eq[w.symbol]?.changePct ?? null,
    trend: eq[w.symbol]?.trend ?? null,
    rsi: eq[w.symbol]?.rsi ?? null,
    stale: !!eq[w.symbol]?.stale,
    inPosition: !!state.positions[w.symbol],
  }));

  const totalPnl = state.equity - state.startingCapital;
  const goalSpan = state.goal.target - state.goal.startEquity;
  const progressPct = goalSpan !== 0 ? ((state.equity - state.goal.startEquity) / goalSpan) * 100 : 0;

  const signals = {
    ts: nowTs,
    iso: iso(nowTs),
    version: 2,
    episodeNum: state.episodeNum,
    equity: round(state.equity, 2),
    walletBalance: round(state.walletBalance, 2),
    startingCapital: state.startingCapital,
    goal: state.goal,
    totalPnl: round(totalPnl, 2),
    totalPnlPct: state.startingCapital > 0 ? round((totalPnl / state.startingCapital) * 100, 2) : 0,
    progressPct: round(progressPct, 2),
    goalGap: round(state.goal.target - state.equity, 2),
    realizedPnlEpisode: round(state.realizedPnlEpisode, 2),
    peakEquity: round(state.peakEquity, 2),
    maxDrawdownPct: round(state.maxDrawdownPct, 4),
    riskState: state.riskState,
    regime: state.regime,
    generation: state.generation,
    aggression: state.aggression,
    lifetime: state.lifetime,
    fundingRate: state.fundingRate ?? null,
    investedNotional: round(investedNotional, 2),
    grossLeverage: round(grossLeverage, 3),
    positions,
    watch,
    episodes: readJSONL(V2.episodes, 10),
    brain: buildBrainV2(state, state.regime),
    world: worldDigest,
  };

  writeJSON(V2.signals, signals);
  return signals;
}

// ---------- The cycle ----------
export async function runCycle() {
  const cfg = loadConfig();
  const state = readJSON(V2.state, null);
  if (!state) {
    throw new Error("No v2 state found. Run `node scripts/v2/init.mjs` first.");
  }

  // 1) prices + history
  const { priceStore, quotes, fx } = await refreshPrices(cfg);

  // 2) enriched quotes + regime
  const { eq, regimeQuotes } = buildEnrichedQuotes(cfg, priceStore, quotes, fx);
  state.regime = regime(regimeQuotes, { halt: state.riskState === "halt" });

  const closeLog = [];

  // 3) mark, funding, exits
  markAndManage(state, eq, cfg, closeLog);

  // 4) recompute equity
  recomputeEquity(state);

  // 5) pending queue -> next-tick fills
  const pending = readJSON(V2.pending, []) || [];
  for (const order of pending) executeOrder(state, order, eq, cfg, closeLog);
  writeJSON(V2.pending, []);

  // 6) live strategy orders
  const strategyOrders = runStrategies(state, eq, cfg, {});
  for (const order of strategyOrders) executeOrder(state, order, eq, cfg, closeLog);

  recomputeEquity(state);

  // 7) episode bookkeeping + learning
  recordEquityPeak(state);
  const endReason = episodeEndReason(state, cfg);

  if (endReason) {
    for (const symbol of Object.keys(state.positions)) {
      const pos = state.positions[symbol];
      closePosition(state, symbol, pos, pos.mark, "episode-end", cfg);
      closeLog.push(symbol);
    }
    recomputeEquity(state);
    const rec = finalizeEpisode(state, endReason);
    onEpisodeEnd(state, rec, cfg);
    nextEpisode(state, cfg);
  } else if (closeLog.length > 0) {
    scoreStrategies();
  }

  const brainLoopMs = (cfg.v2.strategies.brainLoopMinutes ?? 8) * 60000;
  if (!state.lastBrainLoopTs || now() - state.lastBrainLoopTs >= brainLoopMs) {
    evolveTick(state, cfg);
    state.lastBrainLoopTs = now();
  }

  // 8) world + persist + publish
  const worldDigest = await collectWorld(state, cfg);

  state.updatedAt = now();
  state.cycles = (state.cycles || 0) + 1;
  writeJSON(V2.state, state);

  appendJSONL(V2.equity, {
    ts: now(),
    episodeNum: state.episodeNum,
    equity: round(state.equity, 2),
    walletBalance: round(state.walletBalance, 2),
  });

  const signals = publishSignals(state, eq, cfg, worldDigest);

  return { state, signals, closeLog };
}

async function main() {
  if (ONCE) {
    const { signals } = await runCycle();
    log(`cycle complete — equity $${signals.equity} | regime ${signals.regime} | positions ${signals.positions.length}`);
    return;
  }

  const cfg = loadConfig();
  const loopMs = (cfg.v2.strategies.loopSeconds ?? 30) * 1000;
  for (;;) {
    const t0 = Date.now();
    try {
      const { signals } = await runCycle();
      log(`cycle complete — equity $${signals.equity} | regime ${signals.regime} | positions ${signals.positions.length}`);
    } catch (e) {
      log(`cycle error: ${e.stack || e.message}`);
    }
    const elapsed = Date.now() - t0;
    const wait = Math.max(1000, loopMs - elapsed);
    await new Promise((r) => setTimeout(r, wait));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main();
}
