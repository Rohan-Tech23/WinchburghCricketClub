"use client";

import { useEffect, useState } from "react";
import Scoreboard from "@/components/Scoreboard";
import { useScore } from "@/components/useScore";

/**
 * Transparent broadcast overlay. Add this URL as a Web Page Widget in PRISM.
 * Optional query params: ?matchId=... or ?mode=demo (passed to /api/score),
 * ?fit=1 for strip mode (bar fills the whole widget box), and ?debug=1 to outline the widget and show connection status.
 */
export default function OverlayPage() {
  const [opts, setOpts] = useState<{ query: string; debug: boolean; fit: boolean } | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const q = new URLSearchParams();
    for (const k of ["matchId", "mode"]) {
      const v = p.get(k);
      if (v) q.set(k, v);
    }
    setOpts({ query: q.toString(), debug: p.has("debug"), fit: p.has("fit") });
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "transparent" }}>
      {opts && <Poller query={opts.query} debug={opts.debug} fit={opts.fit} />}
    </div>
  );
}

function Poller({ query, debug, fit }: { query: string; debug: boolean; fit: boolean }) {
  const { score, status } = useScore(query, 5000);
  const [size, setSize] = useState("");

  useEffect(() => {
    if (!debug) return;
    const update = () => setSize(`${window.innerWidth}×${window.innerHeight}`);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [debug]);

  return (
    <>
      <Scoreboard score={score} fit={fit} />
      {debug && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            border: "4px solid red",
            pointerEvents: "none",
            font: `bold ${fit ? 10 : 16}px/1.4 -apple-system, sans-serif`,
            color: "#fff",
          }}
        >
          <div style={{ background: "rgba(200,0,0,0.85)", padding: "6px 10px", display: "inline-block" }}>
            OVERLAY DEBUG · {size} · ok {status.ok} · failed {status.failed}
            {status.lastError ? ` · ${status.lastError}` : ""} · {score ? `${score.mode} ${score.runs}/${score.wickets}` : "no score yet"}
          </div>
        </div>
      )}
    </>
  );
}
