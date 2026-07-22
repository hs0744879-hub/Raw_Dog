// web/app/lib/format.ts — small display helpers shared across the dashboard.

export function usd(n: number | null | undefined, dp = 2): string {
  if (n == null || !isFinite(n)) return "—";
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function pct(n: number | null | undefined, dp = 2): string {
  if (n == null || !isFinite(n)) return "—";
  const sign = n >= 0 ? "+" : "";
  return `${sign}${n.toFixed(dp)}%`;
}

export function signed(n: number | null | undefined, dp = 2): string {
  if (n == null || !isFinite(n)) return "—";
  const sign = n >= 0 ? "+" : "-";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

export function tone(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "text-inksoft";
  return n >= 0 ? "text-upink" : "text-downink";
}

export function price(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "—";
  const dp = Math.abs(n) < 1 ? 4 : 2;
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function timeAgo(ts: number | null | undefined): string {
  if (ts == null || !isFinite(ts)) return "—";
  const diffMs = Date.now() - ts;
  const s = Math.max(0, Math.floor(diffMs / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}
