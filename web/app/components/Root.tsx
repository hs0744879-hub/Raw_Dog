"use client";

import { useEffect, useState } from "react";
import { Mascot } from "./visuals";
import DashboardV2 from "./DashboardV2";

export default function Root() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        const json = await res.json();
        if (!cancelled) setData(json);
      } catch {
        // keep showing whatever we last had (or the loading screen) — never crash the page
      }
    }

    poll();
    const id = setInterval(poll, 6000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (!data) {
    return (
      <main className="relative z-10 flex min-h-screen flex-col items-center justify-center gap-4">
        <Mascot size={120} mood="asleep" />
        <p className="font-jp text-lg text-inksoft">waking the bot up…</p>
      </main>
    );
  }

  return <DashboardV2 data={data} />;
}
