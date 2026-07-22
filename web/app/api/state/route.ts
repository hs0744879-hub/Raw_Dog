import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DATA_DIR = path.join(path.resolve(process.cwd(), ".."), "data");

function readJsonSafe<T>(filename: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(path.join(DATA_DIR, filename), "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readJsonlSafe(filename: string, limit = 0): any[] {
  try {
    const raw = fs.readFileSync(path.join(DATA_DIR, filename), "utf8");
    const lines = raw.split("\n").filter((l) => l.trim().length > 0);
    const picked = limit > 0 ? lines.slice(-limit) : lines;
    const out: any[] = [];
    for (const l of picked) {
      try {
        out.push(JSON.parse(l));
      } catch {
        // skip a corrupt line rather than fail the whole read
      }
    }
    return out;
  } catch {
    return [];
  }
}

function downsample(rows: any[], maxPoints: number): any[] {
  if (rows.length <= maxPoints) return rows;
  const step = rows.length / maxPoints;
  const out: any[] = [];
  for (let i = 0; i < maxPoints; i++) out.push(rows[Math.floor(i * step)]);
  return out;
}

export async function GET() {
  const config = readJsonSafe("config.json", {});

  let signals = readJsonSafe<any>("signals.v2.json", null);
  if (!signals) {
    const alt = readJsonSafe<any>("signals.json", null);
    if (alt && alt.version === 2) signals = alt;
  }
  if (!signals) signals = {};

  const state = readJsonSafe("state.v2.json", {});
  const episodes = readJsonlSafe("episodes.jsonl", 40);
  const generations = readJsonlSafe("generations.jsonl", 30).reverse();
  const strategies = readJsonSafe("strategies.json", []);
  const memory = readJsonlSafe("memory.jsonl", 20).reverse();
  const equity = downsample(readJsonlSafe("equity.v2.jsonl", 0), 320);
  const trades = readJsonlSafe("trades.v2.jsonl", 60).reverse();

  const body = {
    config,
    v2: { signals, state, episodes, generations, strategies, memory, equity, trades },
    serverTs: Date.now(),
  };

  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
