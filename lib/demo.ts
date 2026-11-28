/**
 * Demo mode: a deterministic simulated Winchburgh CC run chase.
 *
 * The score is a pure function of (now - demoStartedAt), so every serverless
 * instance shows exactly the same ball without needing to store anything.
 * A new ball is bowled every DEMO_BALL_MS; when the innings ends the result is
 * held for a few balls and then the demo restarts.
 */
import type { MatchState, ScoreState, ScoringAction } from "./types";
import { applyAction, newMatch, toScoreState, MAX_WICKETS } from "./engine";

export const DEMO_BALL_MS = 4000;
const HOLD_EVENTS = 10;
const SEED = 20240611;

const BATTERS = [
  "R. Patel", "J. MacLeod", "S. Ahmed", "C. Murray", "A. Singh", "D. Fraser",
  "K. Reid", "M. Hussain", "L. Grant", "T. Wallace", "B. Kerr",
];
const BOWLERS = ["G. Hamilton", "N. Shah", "P. Douglas", "F. Ross", "E. Brodie"];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function startMatch(): MatchState {
  return newMatch({
    battingTeam: "Winchburgh CC",
    bowlingTeam: "Lothian Lions CC",
    innings: 2,
    target: 168,
    totalOvers: 20,
    batters: [
      { name: BATTERS[0], runs: 0, balls: 0 },
      { name: BATTERS[1], runs: 0, balls: 0 },
    ],
    bowlerName: BOWLERS[0],
    bowlers: { [BOWLERS[0]]: { legalBalls: 0, runs: 0, wickets: 0 } },
  });
}

const isOver = (m: MatchState) =>
  m.wickets >= MAX_WICKETS || m.legalBalls >= m.totalOvers * 6 || (m.target !== null && m.runs >= m.target);

function randomBall(r: number): ScoringAction {
  if (r < 0.3) return { type: "runs", runs: 0 };
  if (r < 0.62) return { type: "runs", runs: 1 };
  if (r < 0.72) return { type: "runs", runs: 2 };
  if (r < 0.74) return { type: "runs", runs: 3 };
  if (r < 0.86) return { type: "runs", runs: 4 };
  if (r < 0.915) return { type: "runs", runs: 6 };
  if (r < 0.955) return { type: "wicket" };
  if (r < 0.98) return { type: "wide" };
  return { type: "noball", batRuns: r < 0.99 ? 0 : 1 };
}

/** Plays `events` deliveries from the start; returns the state and whether the innings finished. */
function simulate(events: number): { m: MatchState; ended: number | null } {
  const rand = mulberry32(SEED);
  let m = startMatch();
  let overIdx = 0;
  for (let i = 0; i < events; i++) {
    if (isOver(m)) return { m, ended: i };
    const before = m.legalBalls;
    const action = randomBall(rand());
    m = applyAction(m, action);
    if (action.type === "wicket" && m.wickets < MAX_WICKETS) {
      const name = BATTERS[m.wickets + 1];
      m = applyAction(m, { type: "edit", patch: m.striker === 0 ? { batter0: name } : { batter1: name } });
    }
    if (m.legalBalls !== before && m.legalBalls % 6 === 0 && !isOver(m)) {
      overIdx++;
      m = applyAction(m, { type: "endOver" });
      m = applyAction(m, { type: "edit", patch: { bowlerName: BOWLERS[overIdx % BOWLERS.length] } });
    }
  }
  return { m, ended: isOver(m) ? events : null };
}

// The innings length is fixed for a given seed — compute once per instance.
let cycleLength: number | null = null;
function getCycle(): number {
  if (cycleLength === null) {
    const full = simulate(10_000);
    cycleLength = (full.ended ?? 200) + HOLD_EVENTS;
  }
  return cycleLength;
}

export function demoScore(now: number, startedAt: number): ScoreState {
  const elapsed = Math.max(0, now - startedAt);
  const events = Math.floor(elapsed / DEMO_BALL_MS) % getCycle();
  const { m } = simulate(events);
  const score = toScoreState(m, "demo", "demo", new Date(now).toISOString());
  if (events === 0) score.statusText = "Winchburgh CC need 168 to win from 20 overs";
  return score;
}
