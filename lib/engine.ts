/**
 * Pure cricket scoring engine used by Manual mode and the Demo simulator.
 * No I/O — easy to reason about and safe to import anywhere.
 */
import type { MatchState, ScoreState, ScoringAction, Mode, MatchPatch } from "./types";

export const MAX_WICKETS = 10;

export function newMatch(partial: Partial<MatchState> = {}): MatchState {
  return {
    battingTeam: "Winchburgh CC",
    bowlingTeam: "Opposition",
    innings: 1,
    target: null,
    totalOvers: 20,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    batters: [
      { name: "Batter 1", runs: 0, balls: 0 },
      { name: "Batter 2", runs: 0, balls: 0 },
    ],
    striker: 0,
    bowlerName: "",
    bowlers: {},
    recentBalls: [],
    statusNote: "",
    ...partial,
  };
}

export const oversFromBalls = (b: number) => `${Math.floor(b / 6)}.${b % 6}`;

const clampInt = (n: unknown, min: number, max: number, fallback: number) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
};
const cleanText = (s: unknown, max = 40) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function pushBall(m: MatchState, label: string) {
  m.recentBalls = [...m.recentBalls, label].slice(-6);
}

function bowlerFig(m: MatchState) {
  const name = m.bowlerName || "Bowler";
  if (!m.bowlerName) m.bowlerName = name;
  return (m.bowlers[name] ??= { legalBalls: 0, runs: 0, wickets: 0 });
}

function swap(m: MatchState) {
  m.striker = m.striker === 0 ? 1 : 0;
}

/** Applies an action and returns a NEW state (input is not mutated). */
export function applyAction(prev: MatchState, action: ScoringAction): MatchState {
  const m: MatchState = structuredClone(prev);
  const bat = m.batters[m.striker];

  switch (action.type) {
    case "runs": {
      const r = clampInt(action.runs, 0, 7, 0);
      const bowl = bowlerFig(m);
      m.runs += r;
      bat.runs += r;
      bat.balls += 1;
      bowl.runs += r;
      bowl.legalBalls += 1;
      m.legalBalls += 1;
      pushBall(m, String(r));
      if (r % 2 === 1) swap(m);
      break;
    }
    case "wicket": {
      const bowl = bowlerFig(m);
      m.wickets = Math.min(MAX_WICKETS, m.wickets + 1);
      bat.balls += 1;
      bowl.wickets += 1;
      bowl.legalBalls += 1;
      m.legalBalls += 1;
      pushBall(m, "W");
      // New batter comes in on strike; name is entered by the scorer.
      m.batters[m.striker] = { name: `Batter ${Math.min(11, m.wickets + 2)}`, runs: 0, balls: 0 };
      break;
    }
    case "wide": {
      const extra = clampInt(action.extra ?? 0, 0, 6, 0);
      const bowl = bowlerFig(m);
      const total = 1 + extra;
      m.runs += total;
      m.extras += total;
      bowl.runs += total;
      pushBall(m, `${total}wd`);
      if (extra % 2 === 1) swap(m);
      break;
    }
    case "noball": {
      const batRuns = clampInt(action.batRuns ?? 0, 0, 6, 0);
      const bowl = bowlerFig(m);
      const total = 1 + batRuns;
      m.runs += total;
      m.extras += 1;
      bat.runs += batRuns;
      bat.balls += 1;
      bowl.runs += total;
      pushBall(m, `${total}nb`);
      if (batRuns % 2 === 1) swap(m);
      break;
    }
    case "swapStrike":
      swap(m);
      break;
    case "endOver":
      swap(m);
      // Clear the bowler so the scorer picks the next one (figures are kept by name).
      m.bowlerName = "";
      break;
    case "edit":
      applyPatch(m, action.patch ?? {});
      break;
    case "swapTeams":
      [m.battingTeam, m.bowlingTeam] = [m.bowlingTeam, m.battingTeam];
      break;
    case "startSecondInnings": {
      const target = m.runs + 1;
      return newMatch({
        battingTeam: m.bowlingTeam,
        bowlingTeam: m.battingTeam,
        innings: 2,
        target,
        totalOvers: m.totalOvers,
      });
    }
    case "reset":
      return newMatch({ battingTeam: m.battingTeam, bowlingTeam: m.bowlingTeam, totalOvers: m.totalOvers });
  }
  return m;
}

function applyPatch(m: MatchState, p: MatchPatch) {
  if (p.battingTeam !== undefined) m.battingTeam = cleanText(p.battingTeam) || m.battingTeam;
  if (p.bowlingTeam !== undefined) m.bowlingTeam = cleanText(p.bowlingTeam) || m.bowlingTeam;
  if (p.innings !== undefined) m.innings = p.innings === 2 ? 2 : 1;
  if (p.target !== undefined) m.target = p.target === null || p.target === 0 ? null : clampInt(p.target, 1, 9999, 0) || null;
  if (p.totalOvers !== undefined) m.totalOvers = clampInt(p.totalOvers, 1, 100, m.totalOvers);
  if (p.statusNote !== undefined) m.statusNote = cleanText(p.statusNote, 80);
  if (p.batter0 !== undefined) m.batters[0].name = cleanText(p.batter0, 30);
  if (p.batter1 !== undefined) m.batters[1].name = cleanText(p.batter1, 30);
  if (p.striker !== undefined) m.striker = p.striker === 1 ? 1 : 0;
  if (p.bowlerName !== undefined) {
    m.bowlerName = cleanText(p.bowlerName, 30);
    if (m.bowlerName) m.bowlers[m.bowlerName] ??= { legalBalls: 0, runs: 0, wickets: 0 };
  }
}

/** Status line: chase equation in the 2nd innings, otherwise the scorer's note. */
export function statusFor(m: MatchState): string {
  if (m.innings === 2 && m.target) {
    const need = m.target - m.runs;
    const ballsLeft = Math.max(0, m.totalOvers * 6 - m.legalBalls);
    if (need <= 0) {
      const wk = MAX_WICKETS - m.wickets;
      return `${m.battingTeam} won by ${wk} wicket${wk === 1 ? "" : "s"}`;
    }
    if (m.wickets >= MAX_WICKETS || ballsLeft === 0) {
      if (need === 1) return "Match tied";
      const by = need - 1;
      return `${m.bowlingTeam} won by ${by} run${by === 1 ? "" : "s"}`;
    }
    return `Need ${need} off ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"}`;
  }
  return m.statusNote;
}

export function toScoreState(m: MatchState, mode: Mode, matchId: string, updatedAt: string): ScoreState {
  const fig = m.bowlerName ? m.bowlers[m.bowlerName] : undefined;
  const ballsLeft = Math.max(0, m.totalOvers * 6 - m.legalBalls);
  const need = m.target ? m.target - m.runs : 0;
  return {
    mode,
    matchId,
    battingTeam: m.battingTeam,
    bowlingTeam: m.bowlingTeam,
    runs: m.runs,
    wickets: m.wickets,
    overs: oversFromBalls(m.legalBalls),
    target: m.innings === 2 ? m.target : null,
    runRate: m.legalBalls ? ((m.runs * 6) / m.legalBalls).toFixed(2) : "0.00",
    requiredRate: m.innings === 2 && m.target && need > 0 && ballsLeft > 0 ? ((need * 6) / ballsLeft).toFixed(2) : null,
    innings: m.innings,
    batters: m.batters.map((b, i) => ({ ...b, onStrike: i === m.striker })),
    bowler: {
      name: m.bowlerName,
      overs: oversFromBalls(fig?.legalBalls ?? 0),
      wickets: fig?.wickets ?? 0,
      runs: fig?.runs ?? 0,
    },
    recentBalls: m.recentBalls.slice(-6),
    statusText: statusFor(m),
    updatedAt,
  };
}
