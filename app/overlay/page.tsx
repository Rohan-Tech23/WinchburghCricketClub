"use client";

import { useEffect, useState } from "react";
import Scoreboard from "@/components/Scoreboard";
import { useScore } from "@/components/useScore";

/**
 * Transparent broadcast overlay. Add this URL as a Web Page Widget in PRISM.
 * Optional query params are passed through to /api/score: ?matchId=... or ?mode=demo
 */
export default function OverlayPage() {
  const [query, setQuery] = useState<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const q = new URLSearchParams();
    for (const k of ["matchId", "mode"]) {
      const v = p.get(k);
      if (v) q.set(k, v);
    }
    setQuery(q.toString());
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "transparent" }}>
      {query !== null && <Poller query={query} />}
    </div>
  );
}

function Poller({ query }: { query: string }) {
  const { score } = useScore(query, 5000);
  return <Scoreboard score={score} />;
}
