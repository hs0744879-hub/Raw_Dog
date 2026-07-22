"use client";

// A tiny deterministic PRNG (mulberry32) so the petal layout is identical on
// the server render and the client hydration — a real Math.random() here
// would cause a hydration mismatch.
function seededRandom(seed: number) {
  let t = seed;
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function Sakura({ count = 16 }: { count?: number }) {
  const rand = seededRandom(1337);
  const petals = Array.from({ length: count }, (_, i) => {
    const left = rand() * 100;
    const size = 8 + rand() * 9;
    const duration = 9 + rand() * 8;
    const delay = -rand() * duration;
    return { id: i, left, size, duration, delay };
  });

  return (
    <>
      {petals.map((p) => (
        <span
          key={p.id}
          className="petal"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}
    </>
  );
}

type Mood = "happy" | "asleep" | "neutral";

export function Mascot({ size = 96, mood = "happy" }: { size?: number; mood?: Mood }) {
  const isAsleep = mood === "asleep";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="floaty"
      role="img"
      aria-label={isAsleep ? "sleeping robot mascot" : "happy robot mascot"}
    >
      <line x1="50" y1="10" x2="50" y2="20" stroke="#ff9eaa" strokeWidth="3" strokeLinecap="round" />
      <circle cx="50" cy="8" r="4" fill="#ff9eaa" />

      <rect x="15" y="20" width="70" height="62" rx="26" fill="#cdcaeb" stroke="#807ea8" strokeWidth="2" />

      <rect x="26" y="34" width="48" height="34" rx="16" fill="#562135" />

      {isAsleep ? (
        <>
          <path d="M36 50 q4 -6 8 0" stroke="#ffd2d9" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M56 50 q4 -6 8 0" stroke="#ffd2d9" strokeWidth="3" fill="none" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="40" cy="50" r="5" fill="#ffd2d9">
            <animate attributeName="opacity" values="1;0.4;1" dur="2.4s" repeatCount="indefinite" />
          </circle>
          <circle cx="60" cy="50" r="5" fill="#ffd2d9">
            <animate attributeName="opacity" values="1;0.4;1" dur="2.4s" repeatCount="indefinite" />
          </circle>
        </>
      )}

      <path d="M42 60 q8 8 16 0" stroke="#ffd2d9" strokeWidth="2.5" fill="none" strokeLinecap="round" />

      <circle cx="24" cy="58" r="5" fill="#ff9eaa" opacity="0.55" />
      <circle cx="76" cy="58" r="5" fill="#ff9eaa" opacity="0.55" />
    </svg>
  );
}
