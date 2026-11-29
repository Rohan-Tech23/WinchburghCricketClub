"use client";

import { useEffect, useRef, useState } from "react";
import type { ScoreState } from "@/lib/types";

/** Colour class for a ball pill. */
function ballKind(label: string): string {
  const l = label.trim().toUpperCase();
  if (!l) return "k-empty";
  if (/WD|NB|LB|\dB$|^B$/.test(l)) return "k-extra";
  if (l === "W" || l === "WKT" || l === "OUT") return "k-W";
  if (l === "0" || l === "•" || l === ".") return "k-dot";
  if (l === "4") return "k-4";
  if (l === "6") return "k-6";
  return "k-run";
}

const ballText = (label: string) => (label === "0" ? "•" : label);
const FLASH: Record<string, string> = { "4": "FOUR", "6": "SIX", W: "WICKET" };

/**
 * TV-style lower-third bar. Fills its parent (which should be positioned);
 * sizing is relative to the parent's width via container query units.
 */
export default function Scoreboard({ score, fit = false }: { score: ScoreState | null; fit?: boolean }) {
  const [flash, setFlash] = useState<string | null>(null);
  const lastBallKey = useRef<string | null>(null);

  // Flash FOUR / SIX / WICKET when a new ball arrives.
  useEffect(() => {
    if (!score) return;
    const key = `${score.matchId}|${score.overs}|${score.runs}|${score.wickets}|${score.recentBalls.join(",")}`;
    const prev = lastBallKey.current;
    lastBallKey.current = key;
    if (prev === null || prev === key) return;
    const last = score.recentBalls[score.recentBalls.length - 1]?.toUpperCase();
    if (last && FLASH[last]) {
      setFlash(last);
      const t = setTimeout(() => setFlash(null), 3500);
      return () => clearTimeout(t);
    }
  }, [score]);

  const s = score;
  const balls = Array.from({ length: 6 }, (_, i) => {
    const list = s?.recentBalls ?? [];
    return list[list.length - 6 + i] ?? "";
  });
  const batters = [0, 1].map((i) => s?.batters[i]);
  const need = s && s.target ? s.target - s.runs : null;

  return (
    <div className={`sb-root ${fit ? "sb-fit" : ""}`} aria-hidden>
      <div className={`sb-wrap ${s ? "is-ready" : ""}`}>
        <div className="sb-tabs">
          <div className={`sb-status ${s?.statusText ? "" : "is-empty"}`}>{s?.statusText || " "}</div>
          <div className={`sb-flash ${flash ? `is-on k-${flash}` : ""}`}>{flash ? FLASH[flash] : " "}</div>
        </div>

        <div className="sb-bar">
          <div className="sb-badge">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sb-logo" src="/wcc-logo.webp" alt="Winchburgh Cricket Club" />
            <span className={`sb-live ${s?.stale ? "is-stale" : ""}`} />
          </div>

          <div className="sb-score">
            <div className="sb-team">{s?.battingTeam ?? ""}</div>
            <div className="sb-runs">
              <span className="sb-runs-big">
                {s?.runs ?? 0}
                <span className="sb-slash">/</span>
                {s?.wickets ?? 0}
              </span>
              <span className="sb-overs">
                <b>{s?.overs ?? "0.0"}</b> OV
              </span>
            </div>
            <div className="sb-meta">
              CRR <b>{s?.runRate ?? "0.00"}</b>
              {s?.target ? (
                <>
                  {"  ·  "}TARGET <b>{s.target}</b>
                  {need !== null && need > 0 ? (
                    <>
                      {"  ·  "}
                      <span className="sb-need">NEED {need}</span>
                    </>
                  ) : null}
                </>
              ) : (
                <>{"  ·  "}v {s?.bowlingTeam ?? ""}</>
              )}
            </div>
          </div>

          <div className="sb-batters">
            {batters.map((b, i) => (
              <div key={i} className={`sb-batter ${b?.onStrike ? "on-strike" : ""}`}>
                <span className="sb-star">{b?.onStrike ? "*" : ""}</span>
                <span className="sb-batter-name">{b?.name || " "}</span>
                <span className="sb-batter-runs">{b ? b.runs : ""}</span>
                <span className="sb-batter-balls">{b ? `(${b.balls})` : ""}</span>
              </div>
            ))}
          </div>

          <div className="sb-bowl">
            <div className="sb-bowler">
              <span className="sb-bowler-name">{s?.bowler.name || " "}</span>
              <span className="sb-bowler-fig">
                <small>O-R-W</small>
                {s ? `${s.bowler.overs}-${s.bowler.runs}-${s.bowler.wickets}` : ""}
              </span>
            </div>
            <div className="sb-balls" style={s?.mode === "playhq" && !s.recentBalls.length ? { visibility: "hidden" } : undefined}>
              {balls.map((b, i) => (
                <span key={i} className={`sb-ball ${ballKind(b)}`}>
                  {ballText(b)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
