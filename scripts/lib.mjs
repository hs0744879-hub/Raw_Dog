// scripts/lib.mjs — shared toolbox: keyless real price data + math helpers.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

// ---------- Paths ----------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT = path.resolve(__dirname, "..");
export const DATA = path.join(ROOT, "data");

export const PATHS = {
  config: path.join(ROOT, "config.json"),
  state: path.join(DATA, "state.json"),
  signals: path.join(DATA, "signals.json"),
  prices: path.join(DATA, "prices.json"),
  trades: path.join(DATA, "trades.jsonl"),
  equity: path.join(DATA, "equity.jsonl"),
  journal: path.join(DATA, "journal.jsonl"),
  playbook: path.join(DATA, "playbook.json"),
  log: path.join(DATA, "engine.log"),
};

// ---------- File helpers (atomic writes) ----------
export function ensureData() {
  fs.mkdirSync(DATA, { recursive: true });
}

export function readJSON(p, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJSON(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, p);
}

export function appendJSONL(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.appendFileSync(p, JSON.stringify(obj) + "\n");
}

export function readJSONL(p, limit = 0) {
  let raw;
  try {
    raw = fs.readFileSync(p, "utf8");
  } catch {
    return [];
  }
  const lines = raw.split("\n").filter((l) => l.trim().length > 0);
  const picked = limit > 0 ? lines.slice(-limit) : lines;
  const out = [];
  for (const l of picked) {
    try {
      out.push(JSON.parse(l));
    } catch {
      // skip a corrupt line rather than fail the whole read
    }
  }
  return out;
}

export function log(msg) {
  const line = `[${iso(now())}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(PATHS.log, line + "\n");
  } catch {
    // logging must never crash the caller
  }
}

export function loadConfig() {
  return readJSON(PATHS.config, {});
}

export function now() {
  return Date.now();
}

export function iso(t) {
  return new Date(t).toISOString();
}

// ---------- Network (keyless, free) ----------
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export async function getText(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      headers: { "User-Agent": UA, Accept: "*/*" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function getJSON(url) {
  const text = await getText(url);
  return JSON.parse(text);
}

export async function YH(sym, range = "6mo", interval = "1d") {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    sym
  )}?range=${range}&interval=${interval}&includePrePost=false`;
  const json = await getJSON(url);
  const result = json?.chart?.result?.[0];
  if (!result) {
    const err = json?.chart?.error?.description || "no result";
    throw new Error(`YH(${sym}): ${err}`);
  }
  return result;
}

export async function fetchQuote(symbol) {
  try {
    const result = await YH(symbol, "5d", "1d");
    const meta = result?.meta;
    if (!meta || meta.regularMarketPrice == null) throw new Error("no meta.regularMarketPrice");
    const price = meta.regularMarketPrice;
    const prevClose = meta.previousClose ?? meta.chartPreviousClose ?? price;
    const changePct = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;
    return {
      symbol,
      price,
      prevClose,
      changePct,
      marketState: meta.marketState || "UNKNOWN",
      currency: meta.currency || "USD",
      sessionStart: meta.regularMarketTime ? meta.regularMarketTime * 1000 : now(),
      ok: true,
    };
  } catch (e) {
    if (symbol.endsWith("-USD")) {
      try {
        const j = await getJSON(`https://api.coinbase.com/v2/prices/${symbol}/spot`);
        const price = parseFloat(j?.data?.amount);
        if (isFinite(price) && price > 0) {
          return {
            symbol,
            price,
            prevClose: price,
            changePct: 0,
            marketState: "COINBASE",
            currency: "USD",
            sessionStart: now(),
            ok: true,
          };
        }
      } catch {
        // fall through to failure
      }
    }
    return { symbol, ok: false };
  }
}

export async function fetchHistory(symbol, range = "6mo", interval = "1d") {
  try {
    const result = await YH(symbol, range, interval);
    const closes = result?.indicators?.quote?.[0]?.close || [];
    return closes.filter((c) => typeof c === "number" && isFinite(c));
  } catch {
    return [];
  }
}

export async function fetchFx() {
  try {
    const result = await YH("USDINR=X", "5d", "1d");
    const price = result?.meta?.regularMarketPrice;
    if (isFinite(price) && price > 0) return price;
  } catch {
    // fall through to default
  }
  return 83.0;
}

// ---------- Indicators ----------
export function sma(arr, n) {
  if (!arr || arr.length < n) return null;
  const slice = arr.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / n;
}

export function rsi(closes, n = 14) {
  if (!closes || closes.length < n + 1) return null;
  const slice = closes.slice(-(n + 1));
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < slice.length; i++) {
    const diff = slice[i] - slice[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / n;
  const avgLoss = losses / n;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function momentum(closes, n = 10) {
  if (!closes || closes.length < n + 1) return null;
  const last = closes[closes.length - 1];
  const prior = closes[closes.length - 1 - n];
  if (!prior) return null;
  return (last - prior) / prior;
}

export function indicators(closes) {
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const r = rsi(closes, 14);
  const mom = momentum(closes, 10);

  let trend = "flat";
  if (sma20 != null && sma50 != null) {
    if (sma20 > sma50 * 1.001) trend = "up";
    else if (sma20 < sma50 * 0.999) trend = "down";
  }

  let bias = "neutral";
  if (r != null) {
    if (r >= 55 && trend !== "down") bias = "bullish";
    else if (r <= 45 && trend !== "up") bias = "bearish";
  }

  return { sma20, sma50, rsi: r, mom, trend, bias };
}

// ---------- Stats (pure) ----------
export function sha256(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 16);
}

export function mean(a) {
  if (!a || a.length === 0) return 0;
  return a.reduce((x, y) => x + y, 0) / a.length;
}

export function stdev(a) {
  if (!a || a.length < 2) return 0;
  const m = mean(a);
  const sq = a.reduce((s, x) => s + (x - m) ** 2, 0);
  return Math.sqrt(sq / (a.length - 1));
}

export function wilsonLB(wins, n, z = 1.96) {
  if (!n) return 0;
  const p = wins / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return (center - margin) / denom;
}

export function sqnOf(rs) {
  if (!rs || rs.length < 2) return 0;
  const sd = stdev(rs);
  if (sd === 0) return 0;
  return Math.sqrt(rs.length) * (mean(rs) / sd);
}

export function profitFactor(rs) {
  if (!rs || rs.length === 0) return 0;
  let grossWin = 0;
  let grossLoss = 0;
  for (const r of rs) {
    if (r > 0) grossWin += r;
    else grossLoss += -r;
  }
  if (grossLoss === 0) return grossWin > 0 ? Infinity : 0;
  return grossWin / grossLoss;
}

export function expectancyStats(rs) {
  const n = rs ? rs.length : 0;
  if (!n) {
    return {
      n: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgWinR: 0,
      avgLossR: 0,
      expectancyR: 0,
      profitFactor: 0,
      sqn: 0,
      wilsonLb: 0,
      breakevenWr: 0,
      tStat: 0,
    };
  }
  const winsArr = rs.filter((r) => r > 0);
  const lossesArr = rs.filter((r) => r <= 0);
  const wins = winsArr.length;
  const losses = lossesArr.length;
  const winRate = wins / n;
  const avgWinR = winsArr.length ? mean(winsArr) : 0;
  const avgLossR = lossesArr.length ? mean(lossesArr) : 0;
  const expectancyR = mean(rs);
  const pf = profitFactor(rs);
  const sqn = sqnOf(rs);
  const wilsonLb = wilsonLB(wins, n);
  const breakevenWr = avgWinR !== avgLossR ? -avgLossR / (avgWinR - avgLossR) : 0.5;
  const sd = stdev(rs);
  const tStat = sd > 0 ? (expectancyR / sd) * Math.sqrt(n) : 0;
  return { n, wins, losses, winRate, avgWinR, avgLossR, expectancyR, profitFactor: pf, sqn, wilsonLb, breakevenWr, tStat };
}

// ---------- Regime ----------
export function regime(quotes = {}, riskState = {}) {
  if (riskState && riskState.halt) return "risk_off";

  const btc = quotes["BTC-USD"] || {};
  const spx = quotes["^GSPC"] || {};
  const nifty = quotes["^NSEI"] || {};

  const btcTrend = btc.trend;
  const spxTrend = spx.trend;
  const niftyTrend = nifty.trend;

  if (btcTrend === "up" && spxTrend === "up" && niftyTrend === "up") return "broad_up";

  if (btcTrend === "down") {
    const highVol = btc.rsi != null && (btc.rsi < 30 || btc.rsi > 70);
    return highVol ? "crypto_down_highvol" : "crypto_down";
  }

  if (spxTrend === "down") return "us_down";

  return "mixed_chop";
}
