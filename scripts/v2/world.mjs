// scripts/v2/world.mjs — the world/senses layer. Keyless, free, cached per source
// with its own TTL, degrades to the last good value on failure, and never
// fabricates a number for a source that's actually down.
import { V2, readJSON, writeJSON, now, round, clamp } from "./store.mjs";
import { getJSON, getText, fetchQuote, mean } from "../lib.mjs";
import { regimeScore, fngBand, aggregateNews } from "../world/score.mjs";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

async function postJSON(url, body) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: ac.signal,
      headers: { "Content-Type": "application/json", "User-Agent": UA, Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

// Extracts <title> text only from inside <item>...</item> blocks, so the feed's
// own channel title never leaks in as if it were a headline.
function extractItemTitles(xml) {
  const items = xml.split(/<item[\s>]/i).slice(1);
  const titles = [];
  for (const chunk of items) {
    const m = chunk.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/s);
    if (m) titles.push(decodeEntities(m[1].trim()));
  }
  return titles;
}

// ---------- Source fetchers ----------
async function fetchMacro() {
  const [tnx, vix, dxy, oil, gold] = await Promise.all([
    fetchQuote("^TNX"), fetchQuote("^VIX"), fetchQuote("DX-Y.NYB"), fetchQuote("CL=F"), fetchQuote("GC=F"),
  ]);
  if (!tnx.ok && !vix.ok && !dxy.ok && !oil.ok && !gold.ok) throw new Error("macro: all quotes failed");
  const m = {
    TNX: tnx.ok ? tnx : null,
    VIX: vix.ok ? vix : null,
    DXY: dxy.ok ? dxy : null,
    oil: oil.ok ? oil : null,
    gold: gold.ok ? gold : null,
  };
  return { quotes: m, score: regimeScore(m) };
}

async function fetchCryptoFng() {
  const j = await getJSON("https://api.alternative.me/fng/?limit=1");
  const row = j?.data?.[0];
  const value = row ? parseInt(row.value, 10) : NaN;
  if (!isFinite(value)) throw new Error("cryptoFng: no value in response");
  return {
    value,
    classification: row.value_classification || fngBand(value),
    asOf: row.timestamp ? new Date(Number(row.timestamp) * 1000).toISOString() : null,
  };
}

// CNN's Fear & Greed endpoint also bundles a genuine CBOE-derived put/call
// series (cboe.com's own CSVs 403 a keyless server-side fetch), so both
// cnnFng and cboePutCall read this one endpoint.
async function fetchCnnFng() {
  const j = await getJSON("https://production.dataviz.cnn.io/index/fearandgreed/graphdata");
  const fg = j?.fear_and_greed;
  const value = fg?.score;
  if (!isFinite(value)) throw new Error("cnnFng: no score in response");
  return { value: round(value, 1), classification: fg.rating || fngBand(value), asOf: fg.timestamp || null };
}

async function fetchCboePutCall() {
  const j = await getJSON("https://production.dataviz.cnn.io/index/fearandgreed/graphdata");
  const rows = j?.put_call_options?.data;
  if (!Array.isArray(rows) || !rows.length) throw new Error("cboePutCall: no data rows");
  const last = rows[rows.length - 1];
  const ageDays = (now() - last.x) / 86400000;
  if (ageDays > 6) {
    return { ratio: null, asOf: new Date(last.x).toISOString(), ageDays: round(ageDays, 1), stale: true };
  }
  return { ratio: round(last.y, 3), asOf: new Date(last.x).toISOString(), ageDays: round(ageDays, 1), stale: false, rating: last.rating };
}

async function fetchHyperliquid() {
  const [meta, assetCtxs] = await postJSON("https://api.hyperliquid.xyz/info", { type: "metaAndAssetCtxs" });
  const universe = meta?.universe || [];
  const rows = [];
  for (const sym of ["BTC", "ETH", "SOL"]) {
    const idx = universe.findIndex((u) => u.name === sym);
    if (idx === -1) continue;
    const ctx = assetCtxs?.[idx];
    if (!ctx) continue;
    const fundingHourly = Number(ctx.funding); // Hyperliquid settles funding hourly
    rows.push({
      symbol: sym,
      fundingHourly,
      funding8h: fundingHourly * 8,
      openInterest: Number(ctx.openInterest),
      markPx: Number(ctx.markPx),
    });
  }
  if (!rows.length) throw new Error("hyperliquid: no rows resolved for BTC/ETH/SOL");
  const avgFunding8h = mean(rows.map((r) => r.funding8h));
  const oiUsd = rows.reduce((a, r) => a + (isFinite(r.openInterest) && isFinite(r.markPx) ? r.openInterest * r.markPx : 0), 0);
  const crowd = avgFunding8h > 0.0003 ? "longs_crowded" : avgFunding8h < -0.0003 ? "shorts_crowded" : "balanced";
  return { rows, avgFunding8h, oiUsd, crowd };
}

async function fetchStocktwitsFor(sym) {
  const j = await getJSON(`https://api.stocktwits.com/api/2/streams/symbol/${encodeURIComponent(sym)}.json`);
  const messages = j?.messages || [];
  let bulls = 0, bears = 0;
  for (const m of messages) {
    const s = m?.entities?.sentiment?.basic;
    if (s === "Bullish") bulls++;
    else if (s === "Bearish") bears++;
  }
  return { symbol: sym, bulls, bears, total: messages.length };
}

async function fetchStocktwits() {
  const syms = ["AAPL", "NVDA", "TSLA"];
  const results = await Promise.allSettled(syms.map(fetchStocktwitsFor));
  const rows = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (!rows.length) throw new Error("stocktwits: all symbols failed (blocked or down)");
  return { rows };
}

async function fetchFedHeadlines() {
  const xml = await getText("https://www.federalreserve.gov/feeds/press_all.xml");
  const titles = extractItemTitles(xml);
  if (!titles.length) throw new Error("fedHeadlines: no items parsed");
  return { titles: titles.slice(0, 15) };
}

async function fetchCryptoNews() {
  const results = await Promise.allSettled([
    getText("https://cointelegraph.com/rss"),
    getText("https://decrypt.co/feed"),
  ]);
  const titles = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    titles.push(...extractItemTitles(r.value));
  }
  if (!titles.length) throw new Error("cryptoNews: both Cointelegraph and Decrypt failed");
  return aggregateNews(titles.map((t) => ({ title: t })));
}

async function fetchGdeltTone() {
  const j = await getJSON('https://api.gdeltproject.org/api/v2/doc/doc?query=%22stock%20market%22&mode=tonechart&format=json');
  const bins = j?.tonechart;
  if (!Array.isArray(bins) || !bins.length) throw new Error("gdeltTone: empty tonechart");
  let totalCount = 0, weighted = 0;
  for (const b of bins) {
    const bin = Number(b.bin);
    const count = Number(b.count);
    if (!isFinite(bin) || !isFinite(count)) continue;
    weighted += bin * count;
    totalCount += count;
  }
  if (totalCount <= 0) throw new Error("gdeltTone: could not compute a weighted average");
  return { avgTone: round(weighted / totalCount, 3), bins: bins.length, totalCount };
}

// ---------- Cache + polling ----------
const TTL_MS = {
  macro: 10 * 60000,
  cryptoFng: 60 * 60000,
  cnnFng: 30 * 60000,
  cboePutCall: 60 * 60000,
  hyperliquid: 5 * 60000,
  stocktwits: 10 * 60000,
  fedHeadlines: 60 * 60000,
  cryptoNews: 15 * 60000,
  gdeltTone: 30 * 60000,
};

const FETCHERS = {
  macro: fetchMacro,
  cryptoFng: fetchCryptoFng,
  cnnFng: fetchCnnFng,
  cboePutCall: fetchCboePutCall,
  hyperliquid: fetchHyperliquid,
  stocktwits: fetchStocktwits,
  fedHeadlines: fetchFedHeadlines,
  cryptoNews: fetchCryptoNews,
  gdeltTone: fetchGdeltTone,
};

async function refreshSource(entry, ttlMs, fetchFn) {
  const nowTs = now();
  // Respect the TTL as a back-off window regardless of ok/fail — a permanently
  // dead source must not get hammered (and block the loop) on every single poll.
  if (entry && entry.ts && nowTs - entry.ts < ttlMs) {
    return entry;
  }
  try {
    const data = await fetchFn();
    return { ok: true, data, ts: nowTs, error: null };
  } catch (e) {
    if (entry && entry.ok) {
      // degrade gracefully: keep the last GOOD value, but be honest this refresh failed,
      // and bump ts so we back off before trying again instead of retrying every cycle
      return { ...entry, error: e.message, refreshFailedAt: nowTs, ts: nowTs };
    }
    return { ok: false, data: null, ts: nowTs, error: e.message };
  }
}

function buildDigest(sources) {
  const macro = sources.macro?.ok ? sources.macro.data : null;
  const cryptoFng = sources.cryptoFng?.ok ? sources.cryptoFng.data : null;
  const cnnFng = sources.cnnFng?.ok ? sources.cnnFng.data : null;
  const putCall = sources.cboePutCall?.ok ? sources.cboePutCall.data : null;
  const hl = sources.hyperliquid?.ok ? sources.hyperliquid.data : null;
  const social = sources.stocktwits?.ok ? sources.stocktwits.data : null;
  const fed = sources.fedHeadlines?.ok ? sources.fedHeadlines.data : null;
  const news = sources.cryptoNews?.ok ? sources.cryptoNews.data : null;

  const extremeCrypto = cryptoFng ? fngBand(cryptoFng.value).startsWith("extreme") : false;
  const extremeStocks = cnnFng ? fngBand(cnnFng.value).startsWith("extreme") : false;
  const strongMacro = macro ? Math.abs(macro.score.score) > 0.6 : false;
  const deep_due = Boolean(extremeCrypto || extremeStocks || strongMacro);

  return {
    regime: macro?.score?.label ?? "unknown",
    risk_posture: macro?.score?.posture ?? "unknown",
    macro,
    crypto: {
      fearGreed: cryptoFng,
      funding: hl ? { avg8h: hl.avgFunding8h, crowd: hl.crowd, oiUsd: hl.oiUsd } : null,
      newsMood: news ? { mean_s: news.mean_s, mixed: news.mixed, volume: news.volume } : null,
    },
    fearGreedCrypto: cryptoFng,
    fearGreedStocks: cnnFng,
    putCall,
    fundingRate: hl?.avgFunding8h ?? null,
    whaleCrowd: hl?.crowd ?? null,
    oiUsd: hl?.oiUsd ?? null,
    fed,
    headlines: news?.top ?? [],
    newsMood: news,
    social,
    thesis: readJSON(V2.worldThesis, null),
    deep_due,
  };
}

export async function collectWorld(state, cfg) {
  const store = readJSON(V2.world, null) || { sources: {} };
  const sources = store.sources || {};

  const keys = Object.keys(FETCHERS);
  const settled = await Promise.allSettled(keys.map((key) => refreshSource(sources[key], TTL_MS[key], FETCHERS[key])));
  keys.forEach((key, i) => {
    sources[key] =
      settled[i].status === "fulfilled"
        ? settled[i].value
        : sources[key] || { ok: false, data: null, ts: now(), error: String(settled[i].reason) };
  });

  const digest = buildDigest(sources);

  if (state) {
    state.fundingRate = sources.hyperliquid?.ok ? sources.hyperliquid.data.avgFunding8h : state.fundingRate ?? null;
  }

  writeJSON(V2.world, { sources, digest, updatedAt: now() });
  return digest;
}
