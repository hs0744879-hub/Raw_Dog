// scripts/world/score.mjs — pure scoring, no network. Turns raw world data into
// small honest numbers: sentiment, fear/greed bands, macro regime, news aggregates.
import { mean, stdev } from "../lib.mjs";

function clampLocal(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

// ---------- Finance sentiment lexicon ----------
const NEGATORS = new Set(["not", "no", "never", "without", "despite"]);

export const POS = {
  surge: 1.5, rally: 1.3, jump: 1.2, gain: 0.8, beat: 1.0, upgrade: 1.2, bullish: 1.5,
  record: 1.0, growth: 0.8, breakout: 1.4, adoption: 1.0, approval: 1.3, inflows: 1.1,
  rebound: 1.0, soar: 1.6, boom: 1.4, upside: 0.9, optimism: 1.0, strong: 0.7,
  outperform: 1.1, win: 0.6, recovery: 0.9, buy: 0.6, accumulate: 0.7,
};

export const NEG = {
  crash: -2.5, plunge: -2.2, plummet: -2.3, slump: -1.5, miss: -1.2, downgrade: -1.3,
  bearish: -1.5, selloff: -1.6, hack: -2.0, fraud: -2.2, scam: -2.0, liquidation: -1.8,
  recession: -2.0, bankruptcy: -2.4, panic: -1.9, collapse: -2.3, tumble: -1.7,
  slide: -1.0, warning: -1.1, risk: -0.6, loss: -1.0, lawsuit: -1.3, investigation: -1.2,
  ban: -1.5, outage: -1.3, delay: -0.8, cut: -1.0, layoffs: -1.4,
};

export function lexiconScore(text) {
  if (!text) return 0;
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  let sum = 0;
  let hits = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let weight = POS[w] ?? NEG[w];
    if (weight == null) continue;
    hits++;
    const prior = i > 0 ? words[i - 1] : null;
    if (prior && NEGATORS.has(prior)) weight *= -0.7;
    sum += weight;
  }

  if (hits === 0) return 0;
  return clampLocal(sum / 3, -1, 1);
}

// ---------- Fear & Greed band ----------
export function fngBand(v) {
  if (v == null || !isFinite(v)) return "unknown";
  if (v <= 24) return "extreme_fear";
  if (v <= 44) return "fear";
  if (v <= 55) return "neutral";
  if (v <= 74) return "greed";
  return "extreme_greed";
}

// ---------- Macro regime score ----------
// m = { TNX, VIX, DXY, oil, gold }, each optionally { price, changePct }.
// Missing pieces contribute 0 (neutral, honest) rather than being guessed.
export function regimeScore(m = {}) {
  const { TNX, VIX, DXY, oil, gold } = m;

  const yieldChg = TNX?.changePct;
  const yieldComponent = isFinite(yieldChg) ? clampLocal(-yieldChg / 3, -1, 1) : 0;

  const dollarChg = DXY?.changePct;
  const dollarComponent = isFinite(dollarChg) ? clampLocal(-dollarChg / 2, -1, 1) : 0;

  const vixPrice = VIX?.price;
  const vixComponent = isFinite(vixPrice) ? clampLocal((20 - vixPrice) / 15, -1, 1) : 0;

  const score = clampLocal(yieldComponent * 0.35 + dollarComponent * 0.35 + vixComponent * 0.3, -1, 1);

  const label = score > 0.15 ? "risk_on" : score < -0.15 ? "risk_off" : "neutral";
  const posture = score >= 0.4 ? "aggressive" : score >= 0.05 ? "normal" : score >= -0.3 ? "cautious" : "defensive";

  const drivers = {
    yields: { changePct: isFinite(yieldChg) ? yieldChg : null, contribution: yieldComponent },
    dollar: { changePct: isFinite(dollarChg) ? dollarChg : null, contribution: dollarComponent },
    vix: { price: isFinite(vixPrice) ? vixPrice : null, contribution: vixComponent },
    oil: { changePct: isFinite(oil?.changePct) ? oil.changePct : null },
    gold: { changePct: isFinite(gold?.changePct) ? gold.changePct : null },
  };

  return { label, score, posture, drivers };
}

// ---------- News aggregation ----------
export function aggregateNews(items = []) {
  const n = items.length;
  if (n === 0) return { mean_s: 0, dispersion: 0, volume: 0, impact: 0, n: 0, top: [], mixed: false };

  const scored = items.map((it) => ({ title: it.title, score: lexiconScore(it.title) }));
  const scores = scored.map((s) => s.score);
  const mean_s = mean(scores);
  const dispersion = stdev(scores);
  const volume = scored.filter((s) => s.score !== 0).length; // headlines that actually carried signal
  const impact = mean_s * (volume / Math.max(1, n));
  const top = [...scored].sort((a, b) => Math.abs(b.score) - Math.abs(a.score)).slice(0, 3);
  const mixed = dispersion > 0.45;

  return { mean_s, dispersion, volume, impact, n, top, mixed };
}
