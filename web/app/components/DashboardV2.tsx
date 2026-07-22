"use client";

import { useState } from "react";
import { Sakura, Mascot } from "./visuals";
import { usd, pct, signed, tone, price, timeAgo } from "../lib/format";

// ---------- small nav icons ----------
const IconOverview = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
const IconPositions = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M3 16V10M8 16V4M13 16V8M18 16V6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
const IconEpisodes = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M5 2.5v15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M5 3.5h9l-2.5 3 2.5 3H5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);
const IconEvolution = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M3 15c3-1 3-4 6-5s3-4 6-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M12 4h3v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const IconStrategies = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M10 4.5c-1.5-1-4-1.3-6-.8v11c2-.5 4.5-.2 6 .8 1.5-1 4-1.3 6-.8v-11c-2-.5-4.5-.2-6 .8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M10 4.5v11" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);
const IconWorld = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
    <path d="M3 10h14M10 3c2 2 2 12 0 14M10 3c-2 2-2 12 0 14" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);
const IconLessons = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M10 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2v.5h4V13.5c0-.8.4-1.5 1-2a5 5 0 0 0-3-9Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    <path d="M8.5 16.5h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);
const IconTrades = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
    <path d="M4 7h11M15 7l-3-3M15 7l-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M16 13H5M5 13l3-3M5 13l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const NAV = [
  { id: "overview", label: "Overview", Icon: IconOverview },
  { id: "positions", label: "Positions", Icon: IconPositions },
  { id: "episodes", label: "Episodes", Icon: IconEpisodes },
  { id: "evolution", label: "Evolution", Icon: IconEvolution },
  { id: "strategies", label: "Strategies", Icon: IconStrategies },
  { id: "world", label: "World", Icon: IconWorld },
  { id: "lessons", label: "Lessons", Icon: IconLessons },
  { id: "trades", label: "Trades", Icon: IconTrades },
] as const;

type NavId = (typeof NAV)[number]["id"];

// ---------- tiny shared pieces ----------
function EmptyNote({ text }: { text: string }) {
  return <p className="card-quiet px-4 py-3 text-sm text-inksoft">{text}</p>;
}

function MiniStat({ label, value, toneClass }: { label: string; value: any; toneClass?: string }) {
  return (
    <div>
      <p className="text-[11px] text-inksoft/70">{label}</p>
      <p className={`tnum font-semibold capitalize ${toneClass ?? "text-ink"}`}>{value}</p>
    </div>
  );
}

function Sparkline({ points }: { points: number[] }) {
  if (!points || points.length < 2) return <div className="h-12" />;
  const w = 100, h = 32;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const step = w / (points.length - 1);
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${(i * step).toFixed(2)} ${(h - ((p - min) / span) * h).toFixed(2)}`).join(" ");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-12 w-full">
      <path d={d} fill="none" stroke={up ? "var(--color-up)" : "var(--color-down)"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------- Overview ----------
function AwayBanner({ episodes, signals }: { episodes: any[]; signals: any }) {
  const last = episodes?.[episodes.length - 1];
  if (!last) {
    return (
      <div className="card-quiet flex items-center gap-3 px-5 py-4">
        <span className="text-2xl">🌱</span>
        <p className="text-sm text-inksoft">Run 1 in progress — no finished runs yet. The bot is finding its footing.</p>
      </div>
    );
  }
  const icon = last.blownUp ? "💀" : last.endReason === "goal" ? "🎯" : "✨";
  const agg = signals.aggression ?? {};
  return (
    <div className="card flex flex-wrap items-center gap-4 px-5 py-4">
      <span className="text-3xl">{icon}</span>
      <div className="min-w-[220px] flex-1">
        <p className="font-display text-base">
          Run #{last.episodeNum} finished {timeAgo(last.endedAt)} — <span className={tone(last.returnPct)}>{pct(last.returnPct)}</span>
        </p>
        <p className="mt-0.5 text-xs text-inksoft">
          Now on generation {signals.generation ?? "—"}, leverage {agg.leverageCap ?? "—"}x, Kelly {agg.kellyFraction != null ? (agg.kellyFraction * 100).toFixed(0) : "—"}%.
        </p>
      </div>
    </div>
  );
}

function GoalBar({ goal, progressPct }: { goal: any; progressPct: number }) {
  const noDeadline = (goal?.deadlineHours ?? 0) >= 1000;
  const hoursLeft = !noDeadline && goal?.startedAt ? Math.max(0, goal.deadlineHours - (Date.now() - goal.startedAt) / 3600000) : null;
  const fillPct = Math.max(0, Math.min(100, progressPct ?? 0));
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-inksoft">
        <span>Goal . {usd(goal?.target, 0)}</span>
        <span className="tnum">{noDeadline ? "no deadline, fast as it can" : `${hoursLeft?.toFixed(1)}h left`} . {pct(progressPct)}</span>
      </div>
      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-white/50">
        <div className="h-full rounded-full bg-gradient-to-r from-sakura via-gold to-up" style={{ width: `${fillPct}%` }} />
      </div>
    </div>
  );
}

function EquityCard({ signals, equityRows }: { signals: any; equityRows: any[] }) {
  const points = (equityRows ?? []).map((e: any) => e.equity).filter((n: any) => isFinite(n));
  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-inksoft">Account Equity . Episode {signals.episodeNum ?? "—"}</p>
          <p className="tnum mt-1 font-display text-4xl sm:text-5xl">{usd(signals.equity)}</p>
          <p className={`tnum mt-1 text-sm ${tone(signals.totalPnl)}`}>
            {signed(signals.totalPnl)} ({pct(signals.totalPnlPct)}) <span className="text-inksoft">this run . from {usd(signals.startingCapital, 0)}</span>
          </p>
        </div>
        <div className="space-y-1 text-right text-xs text-inksoft">
          <p>Gross leverage <span className="tnum text-ink">{signals.grossLeverage != null ? signals.grossLeverage.toFixed(2) : "—"}x</span></p>
          <p>Max drawdown <span className="tnum text-downink">{((signals.maxDrawdownPct ?? 0) * 100).toFixed(2)}%</span></p>
        </div>
      </div>
      <div className="mt-4">
        <Sparkline points={points} />
      </div>
      <div className="mt-4">
        <GoalBar goal={signals.goal} progressPct={signals.progressPct} />
      </div>
    </div>
  );
}

function BotCard({ signals }: { signals: any }) {
  const lifetime = signals.lifetime ?? {};
  const agg = signals.aggression ?? {};
  const levPct = agg.leverageCeiling ? Math.min(100, (agg.leverageCap / agg.leverageCeiling) * 100) : 0;
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2">
        <span className="live-dot inline-block h-2.5 w-2.5 rounded-full bg-up" />
        <p className="text-xs uppercase tracking-wide text-inksoft">The Bot</p>
      </div>
      <div className="mt-2 flex items-center gap-4">
        <Mascot size={64} mood="happy" />
        <div className="text-sm">
          <p className="font-display text-lg">Generation {signals.generation ?? "—"}</p>
          <p className="mt-0.5 text-xs text-inksoft">{lifetime.episodes ?? 0} runs . {lifetime.totalBlowups ?? 0} blow-ups</p>
          <p className="text-xs text-inksoft">Best run {pct(lifetime.bestEpisodeReturnPct)}</p>
          <p className="text-xs text-inksoft">Last tick {timeAgo(signals.ts)}</p>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex items-center justify-between text-xs text-inksoft">
          <span>Aggression . earned leverage</span>
          <span className="tnum">{agg.leverageCap ?? "—"}x / {agg.leverageCeiling ?? "—"}x</span>
        </div>
        <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-white/50">
          <div className="h-full rounded-full bg-gradient-to-r from-up via-gold to-down" style={{ width: `${levPct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-inksoft">
          <span>Kelly {agg.kellyFraction != null ? (agg.kellyFraction * 100).toFixed(0) : "—"}%</span>
          <span>Unlock level {agg.unlockedLevel ?? 0}</span>
        </div>
      </div>
    </div>
  );
}

function MiniWorldCard({ world }: { world: any }) {
  return (
    <div className="card p-5">
      <p className="font-display text-lg">World</p>
      <div className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <MiniStat label="Regime" value={world?.regime ?? "—"} />
        <MiniStat label="Crypto F&G" value={world?.fearGreedCrypto?.value ?? "—"} />
        <MiniStat label="Stock F&G" value={world?.fearGreedStocks?.value ?? "—"} />
        <MiniStat label="Funding 8h" value={world?.fundingRate != null ? pct(world.fundingRate * 100) : "—"} />
      </div>
    </div>
  );
}

function OverviewView({ signals, episodes, equityRows, world, positions }: any) {
  return (
    <div className="space-y-5">
      <AwayBanner episodes={episodes} signals={signals} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <EquityCard signals={signals} equityRows={equityRows} />
        </div>
        <BotCard signals={signals} />
      </div>
      <div>
        <p className="mb-2 font-display text-lg">Open Positions</p>
        {positions.length === 0 ? (
          <EmptyNote text="No open positions right now." />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {positions.map((p: any) => (
              <PositionCard key={p.symbol} pos={p} />
            ))}
          </div>
        )}
      </div>
      <MiniWorldCard world={world} />
    </div>
  );
}

// ---------- Positions ----------
function LiquidationRunway({ mark, liqPrice }: { mark: number; liqPrice: number }) {
  const distPct = mark ? Math.abs((mark - liqPrice) / mark) * 100 : 0;
  const status = distPct < 4 ? "danger" : distPct < 12 ? "watch" : "safe";
  const color = status === "danger" ? "var(--color-downink)" : status === "watch" ? "var(--color-gold)" : "var(--color-upink)";
  const fillPct = Math.max(4, Math.min(100, (distPct / 25) * 100));
  return (
    <div>
      <div className="flex items-center justify-between text-[11px] text-inksoft">
        <span>Liquidation runway</span>
        <span className="tnum font-semibold" style={{ color }}>{distPct.toFixed(1)}% . {status}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/50">
        <div className="h-full rounded-full" style={{ width: `${fillPct}%`, background: color }} />
      </div>
    </div>
  );
}

function PositionCard({ pos }: { pos: any }) {
  const isLong = pos.side === "long";
  const symbolShort = (pos.symbol ?? "").replace("-USD", "");
  return (
    <div className="card-quiet p-4">
      <div className="flex items-center justify-between">
        <span className={`pill px-2.5 py-0.5 text-[11px] font-semibold ${isLong ? "bg-up/15 text-upink" : "bg-down/15 text-downink"}`}>
          {isLong ? "LONG" : "SHORT"}
        </span>
        <span className="text-xs text-inksoft">{pos.leverage}x . {pos.strategy_id ?? "—"}</span>
      </div>
      <div className="mt-2 flex items-baseline justify-between">
        <p className="font-display text-lg">{symbolShort}</p>
        <div className="text-right">
          <p className={`tnum font-semibold ${tone(pos.uPnl)}`}>{signed(pos.uPnl)}</p>
          <p className={`tnum text-xs ${tone(pos.roiPct)}`}>{pct(pos.roiPct)}</p>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-inksoft">
        <div><p className="text-inksoft/70">Entry</p><p className="tnum text-ink">{price(pos.entry)}</p></div>
        <div><p className="text-inksoft/70">Mark</p><p className="tnum text-ink">{price(pos.mark)}</p></div>
        <div><p className="text-inksoft/70">Notional</p><p className="tnum text-ink">{usd(pos.notional, 0)}</p></div>
      </div>
      <div className="mt-3">
        <LiquidationRunway mark={pos.mark} liqPrice={pos.liqPrice} />
      </div>
    </div>
  );
}

function PositionsView({ positions }: { positions: any[] }) {
  return (
    <div className="space-y-4">
      <p className="font-display text-xl">Open Positions</p>
      {positions.length === 0 ? (
        <EmptyNote text="Nothing open right now." />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {positions.map((p: any) => (
            <PositionCard key={p.symbol} pos={p} />
          ))}
        </div>
      )}
      <p className="card-quiet px-4 py-3 text-xs text-inksoft/80">
        Liquidation is computed on a smoothed mark price, with real fees + funding + slippage. The bar shows how close each position is to being wiped out.
      </p>
    </div>
  );
}

// ---------- Episodes ----------
function EpisodeBar({ ep, maxAbs }: { ep: any; maxAbs: number }) {
  const heightPx = 12 + (maxAbs ? Math.abs(ep.returnPct) / maxAbs : 0) * 52;
  const color = ep.blownUp ? "var(--color-downink)" : ep.returnPct > 0 ? "var(--color-upink)" : "var(--color-gold)";
  return (
    <div className="flex shrink-0 flex-col items-center gap-1" title={`Run #${ep.episodeNum}: ${pct(ep.returnPct)}`}>
      <span className="h-4 text-xs">{ep.blownUp ? "💀" : ""}</span>
      <div className="w-3 rounded-full" style={{ height: heightPx, background: color }} />
      <span className="text-[9px] text-inksoft">{ep.episodeNum}</span>
    </div>
  );
}

function EpisodesView({ episodes, signals }: { episodes: any[]; signals: any }) {
  const finished = episodes ?? [];
  const maxAbs = Math.max(1, ...finished.map((e: any) => Math.abs(e.returnPct)));
  return (
    <div className="space-y-5">
      <p className="text-sm text-inksoft">Each run goes until it hits the goal, runs out of time, or blows up, then resets and tries again, sharper.</p>
      {finished.length >= 3 ? (
        <div className="card flex items-end gap-2 overflow-x-auto p-5">
          {finished.map((ep: any) => (
            <EpisodeBar key={ep.episodeId} ep={ep} maxAbs={maxAbs} />
          ))}
        </div>
      ) : (
        <div className="card-quiet flex items-center gap-3 p-5">
          <Mascot size={48} mood="happy" />
          <p className="text-sm text-inksoft">Episode {signals.episodeNum ?? 1} in progress — the timeline fills in once a few runs finish.</p>
        </div>
      )}
      <div>
        <p className="mb-2 font-display text-lg">Finished Runs</p>
        {finished.length === 0 ? (
          <EmptyNote text="No finished runs yet." />
        ) : (
          <div className="card divide-y divide-white/50 overflow-x-auto">
            {[...finished].reverse().map((ep: any) => (
              <div key={ep.episodeId} className="flex min-w-max flex-wrap items-center gap-4 px-5 py-3 text-sm">
                <span className="font-display">Run #{ep.episodeNum}</span>
                <span className="text-xs capitalize text-inksoft">{ep.endReason}{ep.blownUp ? " 💀" : ""}</span>
                <span className="text-xs text-inksoft">Peak {usd(ep.peakEquity)}</span>
                <span className="text-xs text-downink">DD {((ep.maxDrawdownPct ?? 0) * 100).toFixed(2)}%</span>
                <span className={`tnum ml-auto font-semibold ${tone(ep.returnPct)}`}>{pct(ep.returnPct)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Evolution ----------
function EvolutionView({ generations }: { generations: any[] }) {
  const list = generations ?? [];
  return (
    <div className="space-y-4">
      <p className="font-display text-xl">Evolution, Level-Ups</p>
      <p className="text-sm text-inksoft">Every finished run banks a lesson and may promote or retire a strategy, retune Kelly, and unlock (or claw back) leverage.</p>
      {list.length === 0 ? (
        <div className="card-quiet flex flex-col items-center gap-2 p-6 text-center">
          <Mascot size={56} mood="asleep" />
          <p className="text-sm text-inksoft">No level-ups yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((g: any, i: number) => (
            <div key={`${g.generation}-${g.episodeNum}-${i}`} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display">Gen {g.generation} after run #{g.episodeNum}</p>
                <p className="tnum text-xs text-inksoft">{g.leverageCap}x . Kelly {g.kellyFraction != null ? (g.kellyFraction * 100).toFixed(0) : "—"}%</p>
              </div>
              <p className="mt-1.5 text-sm text-inksoft">{g.note}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Strategies ----------
function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    active: "bg-up/15 text-upink",
    candidate: "bg-lavsoft/40 text-lav",
    probation: "bg-gold/20 text-gold",
    retired: "bg-down/15 text-downink",
  };
  return <span className={`pill px-2.5 py-0.5 text-[11px] font-semibold capitalize ${map[status] ?? "text-inksoft"}`}>{status}</span>;
}

function StrategyCard({ s }: { s: any }) {
  return (
    <div className="card-quiet p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display">{s.name}</p>
        <StatusPill status={s.status} />
      </div>
      <p className="mt-1 text-xs text-inksoft">n={s.n ?? 0} . Kelly {s.kelly != null ? (s.kelly * 100).toFixed(0) : "—"}%</p>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center text-[11px]">
        <div><p className="text-inksoft/70">Exp R</p><p className={`tnum font-semibold ${tone(s.expectancy_R)}`}>{s.expectancy_R != null ? s.expectancy_R.toFixed(2) : "—"}</p></div>
        <div><p className="text-inksoft/70">PF</p><p className="tnum text-ink">{s.pf != null ? s.pf.toFixed(2) : "—"}</p></div>
        <div><p className="text-inksoft/70">DSR</p><p className="tnum text-ink">{s.dsr != null ? s.dsr.toFixed(2) : "—"}</p></div>
        <div><p className="text-inksoft/70">Conf</p><p className="tnum text-ink">{s.confidence != null ? (s.confidence * 100).toFixed(0) + "%" : "—"}</p></div>
      </div>
    </div>
  );
}

function StrategiesView({ strategies }: { strategies: any[] }) {
  const list = strategies ?? [];
  const allCandidate = list.length > 0 && list.every((s: any) => s.status === "candidate");
  return (
    <div className="space-y-4">
      <p className="font-display text-xl">Strategy Book</p>
      <p className="text-sm text-inksoft">A strategy only earns active after it proves a real edge (statistical gates + Deflated Sharpe). Losers get retired.</p>
      {allCandidate && <EmptyNote text="All strategies are still early candidates — none has enough of a track record to be judged yet." />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((s: any) => (
          <StrategyCard key={s.id} s={s} />
        ))}
      </div>
    </div>
  );
}

// ---------- World ----------
function fngBandLocal(v: number | null | undefined) {
  if (v == null || !isFinite(v)) return "unknown";
  if (v <= 24) return "extreme_fear";
  if (v <= 44) return "fear";
  if (v <= 55) return "neutral";
  if (v <= 74) return "greed";
  return "extreme_greed";
}
const FNG_LABEL: Record<string, string> = {
  extreme_fear: "Extreme Fear",
  fear: "Fear",
  neutral: "Neutral",
  greed: "Greed",
  extreme_greed: "Extreme Greed",
  unknown: "Unknown",
};
function fngColor(band: string) {
  if (band === "extreme_fear" || band === "fear") return "text-downink";
  if (band === "greed" || band === "extreme_greed") return "text-upink";
  if (band === "neutral") return "text-gold";
  return "text-inksoft";
}

function FearGreedGauge({ label, fg }: { label: string; fg: any }) {
  const value = fg?.value;
  const band = fngBandLocal(value);
  const markerPct = value != null ? Math.max(0, Math.min(100, value)) : 50;
  return (
    <div className="card-quiet p-4">
      <p className="text-xs uppercase tracking-wide text-inksoft">{label}</p>
      <p className={`mt-1 font-display text-2xl ${fngColor(band)}`}>{FNG_LABEL[band]}</p>
      <p className="tnum text-xs text-inksoft">{value != null ? value : "—"} / 100</p>
      <div className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-gradient-to-r from-down via-gold to-up">
        <div
          className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink shadow"
          style={{ left: `${markerPct}%` }}
        />
      </div>
    </div>
  );
}

function MacroFlowCard({ world }: { world: any }) {
  const macro = world?.macro;
  const drivers = macro?.score?.drivers;
  return (
    <div className="card p-5">
      <p className="font-display text-lg">Macro & Flow</p>
      <div className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        <MiniStat label="Regime" value={world?.regime ?? "—"} />
        <MiniStat label="Funding 8h" value={world?.fundingRate != null ? pct(world.fundingRate * 100) : "—"} toneClass={tone(world?.fundingRate)} />
        <MiniStat label="Crypto OI" value={world?.oiUsd != null ? usd(world.oiUsd, 0) : "—"} />
        <MiniStat label="Whales" value={world?.whaleCrowd ?? "—"} />
        <MiniStat label="News mood" value={world?.newsMood?.mean_s != null ? world.newsMood.mean_s.toFixed(2) : "—"} toneClass={tone(world?.newsMood?.mean_s)} />
        <MiniStat label="Put/Call" value={world?.putCall && !world.putCall.stale && world.putCall.ratio != null ? world.putCall.ratio.toFixed(2) : "—"} />
      </div>
      {macro?.score && (
        <p className="mt-4 text-xs text-inksoft">
          Macro line: yields {drivers?.yields?.changePct != null ? pct(drivers.yields.changePct) : "—"}, dollar{" "}
          {drivers?.dollar?.changePct != null ? pct(drivers.dollar.changePct) : "—"}, VIX {drivers?.vix?.price ?? "—"} — posture{" "}
          <span className="capitalize">{macro.score.posture}</span>.
        </p>
      )}
    </div>
  );
}

function ThesisCard({ thesis }: { thesis: any }) {
  return (
    <div className="card-quiet flex items-start gap-3 p-4">
      <span className="text-xl">🌸</span>
      <p className="text-sm text-inksoft">{thesis ? (typeof thesis === "string" ? thesis : JSON.stringify(thesis)) : "No thesis written yet."}</p>
    </div>
  );
}

function HeadlinesCard({ fed, headlines }: { fed: any; headlines: any[] }) {
  const fedTitles: string[] = fed?.titles?.slice(0, 5) ?? [];
  const newsTitles: string[] = (headlines ?? []).map((h: any) => h.title).slice(0, 5);
  return (
    <div className="card p-5">
      <p className="font-display text-lg">Headlines</p>
      {fedTitles.length > 0 && (
        <div className="mt-3">
          <p className="text-xs uppercase tracking-wide text-inksoft">Fed</p>
          <ul className="mt-1 space-y-1 text-sm text-inksoft">
            {fedTitles.map((t, i) => (
              <li key={i} className="truncate">• {t}</li>
            ))}
          </ul>
        </div>
      )}
      {newsTitles.length > 0 && (
        <div className="mt-3">
          <p className="text-xs uppercase tracking-wide text-inksoft">News</p>
          <ul className="mt-1 space-y-1 text-sm text-inksoft">
            {newsTitles.map((t, i) => (
              <li key={i} className="truncate">• {t}</li>
            ))}
          </ul>
        </div>
      )}
      {fedTitles.length === 0 && newsTitles.length === 0 && <p className="mt-2 text-sm text-inksoft">No headlines available right now.</p>}
    </div>
  );
}

function WorldView({ world }: { world: any }) {
  return (
    <div className="space-y-5">
      <p className="font-display text-xl">World</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FearGreedGauge label="Crypto Fear & Greed" fg={world?.fearGreedCrypto} />
        <FearGreedGauge label="Stock Fear & Greed" fg={world?.fearGreedStocks} />
      </div>
      <MacroFlowCard world={world} />
      <ThesisCard thesis={world?.thesis} />
      <HeadlinesCard fed={world?.fed} headlines={world?.headlines} />
    </div>
  );
}

// ---------- Lessons ----------
function lessonTitle(m: any) {
  const kindLabel = m.kind === "blowup" ? "Blow-up" : m.kind === "win" ? "Win" : m.kind === "loss" ? "Loss" : "Note";
  return m.strategy_id ? `${kindLabel}: ${m.strategy_id}` : kindLabel;
}

function KindPill({ kind }: { kind: string }) {
  const cls = kind === "blowup" ? "bg-down/15 text-downink" : kind === "win" ? "bg-up/15 text-upink" : "bg-gold/20 text-gold";
  return <span className={`pill px-2.5 py-0.5 text-[11px] font-semibold capitalize ${cls}`}>{kind}</span>;
}

function LessonCard({ m }: { m: any }) {
  return (
    <div className="card-quiet p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-display">{lessonTitle(m)}</p>
        <KindPill kind={m.kind} />
      </div>
      <p className="mt-2 text-sm text-inksoft">{m.text}</p>
      <p className="mt-2 text-[11px] text-inksoft/70">{m.regime ?? "—"} . importance {m.importance ?? "—"}</p>
    </div>
  );
}

function LessonsView({ memory }: { memory: any[] }) {
  const list = memory ?? [];
  return (
    <div className="space-y-4">
      <p className="font-display text-xl">Lessons Banked</p>
      <p className="text-sm text-inksoft">The bot learns harder from blow-ups than wins. Each is tagged to a market regime.</p>
      {list.length === 0 ? (
        <div className="card-quiet flex flex-col items-center gap-2 p-6 text-center">
          <Mascot size={56} mood="asleep" />
          <p className="text-sm text-inksoft">No lessons banked yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {list.map((m: any, i: number) => (
            <LessonCard key={i} m={m} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Trades ----------
function TradeRow({ t }: { t: any }) {
  const isOpen = t.op === "open";
  const isLong = t.side === "long";
  const margin = isOpen && t.leverage ? (t.qty * t.price) / t.leverage : null;
  return (
    <div className="flex min-w-max flex-wrap items-center gap-3 px-4 py-3 text-sm">
      <span className={`pill px-2 py-0.5 text-[10px] font-semibold ${isOpen ? "bg-lavsoft/40 text-lav" : "bg-white/60 text-inksoft"}`}>
        {isOpen ? "OPEN" : "CLOSE"}
      </span>
      <span className={`text-[11px] font-semibold ${isLong ? "text-upink" : "text-downink"}`}>{isLong ? "LONG" : "SHORT"}</span>
      <span className="font-display">{(t.symbol ?? "").replace("-USD", "")}</span>
      <span className="text-xs text-inksoft">{t.leverage ? `${t.leverage}x` : ""}</span>
      <span className="min-w-[80px] flex-1 truncate text-xs text-inksoft">{t.reason ?? "—"}</span>
      <span className={`tnum ml-auto font-semibold ${isOpen ? "text-ink" : tone(t.net_pnl)}`}>{isOpen ? usd(margin) : signed(t.net_pnl)}</span>
      <span className="w-full text-[10px] text-inksoft/70 sm:w-auto">{timeAgo(t.ts)}</span>
    </div>
  );
}

function TradesView({ trades }: { trades: any[] }) {
  const list = trades ?? [];
  return (
    <div className="space-y-3">
      <p className="font-display text-xl">Recent Fills</p>
      {list.length === 0 ? (
        <EmptyNote text="No fills yet." />
      ) : (
        <div className="card divide-y divide-white/50 overflow-x-auto">
          {list.map((t: any, i: number) => (
            <TradeRow key={`${t.trade_id}-${t.op}-${i}`} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Sidebar ----------
function FBadge({ size = 10 }: { size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sakura to-gold font-display text-white"
      style={{ width: `${size * 4}px`, height: `${size * 4}px`, fontSize: `${size * 1.6}px` }}
    >
      F
    </div>
  );
}

function NavButton({ item, active, onClick }: { item: (typeof NAV)[number]; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-sm transition-colors ${
        active ? "bg-sakura/20 font-semibold text-ink" : "text-inksoft hover:bg-white/50"
      }`}
    >
      <item.Icon />
      {item.label}
    </button>
  );
}

function MobilePill({ item, active, onClick }: { item: (typeof NAV)[number]; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs ${
        active ? "bg-sakura font-semibold text-white" : "pill text-inksoft"
      }`}
    >
      <item.Icon />
      {item.label}
    </button>
  );
}

// ---------- Root dashboard ----------
export default function DashboardV2({ data }: { data: any }) {
  const [tab, setTab] = useState<NavId>("overview");

  const v2 = data?.v2 ?? {};
  const signals = v2.signals ?? {};
  const episodes = v2.episodes ?? [];
  const generations = v2.generations ?? [];
  const strategies = v2.strategies ?? [];
  const memory = v2.memory ?? [];
  const equityRows = v2.equity ?? [];
  const trades = v2.trades ?? [];
  const positions = signals.positions ?? [];
  const world = signals.world ?? {};

  return (
    <main className="relative z-10 min-h-screen overflow-x-hidden">
      <Sakura />
      <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
        <div className="mb-4 -mx-4 overflow-x-auto px-4 lg:hidden">
          <div className="flex items-center gap-2 pb-1">
            <FBadge size={8} />
            {NAV.map((item) => (
              <MobilePill key={item.id} item={item} active={tab === item.id} onClick={() => setTab(item.id)} />
            ))}
          </div>
        </div>

        <div className="lg:grid lg:grid-cols-[240px_1fr] lg:items-start lg:gap-6">
          <aside className="hidden lg:sticky lg:top-6 lg:block">
            <div className="card flex flex-col gap-1 p-5">
              <div className="flex items-center gap-3">
                <FBadge size={10} />
                <div>
                  <p className="font-display text-base leading-tight">@FabRichhhhhh</p>
                  <p className="text-[11px] text-inksoft">Apex Trading Bot . v2</p>
                </div>
              </div>
              <nav className="mt-4 flex flex-col gap-1">
                {NAV.map((item) => (
                  <NavButton key={item.id} item={item} active={tab === item.id} onClick={() => setTab(item.id)} />
                ))}
              </nav>
              <p className="mt-4 border-t border-white/60 pt-3 text-[11px] leading-snug text-inksoft/80">
                Simulation on real live prices. Fake money, real lessons. Honest by design, it can lose everything, it never lies.
              </p>
            </div>
          </aside>

          <div className="min-w-0">
            {tab === "overview" && <OverviewView signals={signals} episodes={episodes} equityRows={equityRows} world={world} positions={positions} />}
            {tab === "positions" && <PositionsView positions={positions} />}
            {tab === "episodes" && <EpisodesView episodes={episodes} signals={signals} />}
            {tab === "evolution" && <EvolutionView generations={generations} />}
            {tab === "strategies" && <StrategiesView strategies={strategies} />}
            {tab === "world" && <WorldView world={world} />}
            {tab === "lessons" && <LessonsView memory={memory} />}
            {tab === "trades" && <TradesView trades={trades} />}
          </div>
        </div>
      </div>
    </main>
  );
}
