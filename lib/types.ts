/** Shared types used by the API, overlay and admin panel. Client-safe (no server imports). */

export type Mode = "playhq" | "manual" | "demo";

export interface BatterState {
  name: string;
  runs: number;
  balls: number;
  onStrike: boolean;
}

export interface BowlerState {
  name: string;
  overs: string;
  wickets: number;
  runs: number;
}

/** The public score payload served by GET /api/score and rendered by the overlay. */
export interface ScoreState {
  mode: Mode;
  matchId: string;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  target: number | null;
  runRate: string;
  batters: BatterState[];
  bowler: BowlerState;
  recentBalls: string[];
  statusText: string;
  updatedAt: string;
  /** Optional extras */
  innings?: 1 | 2;
  requiredRate?: string | null;
  /** True when PlayHQ failed and we're serving the last cached score. */
  stale?: boolean;
}

/* ---------- Manual / demo scoring engine state ---------- */

export interface BatterLine {
  name: string;
  runs: number;
  balls: number;
}

export interface BowlerFigures {
  legalBalls: number;
  runs: number;
  wickets: number;
}

export interface MatchState {
  battingTeam: string;
  bowlingTeam: string;
  innings: 1 | 2;
  target: number | null;
  totalOvers: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  batters: [BatterLine, BatterLine];
  striker: 0 | 1;
  bowlerName: string;
  /** Figures for every bowler used this innings, keyed by name. */
  bowlers: Record<string, BowlerFigures>;
  recentBalls: string[];
  /** Free text shown when there's no chase equation, e.g. toss result. */
  statusNote: string;
}

export interface MatchPatch {
  battingTeam?: string;
  bowlingTeam?: string;
  innings?: 1 | 2;
  target?: number | null;
  totalOvers?: number;
  statusNote?: string;
  batter0?: string;
  batter1?: string;
  bowlerName?: string;
  striker?: 0 | 1;
}

export type ScoringAction =
  | { type: "runs"; runs: number }
  | { type: "wicket" }
  | { type: "wide"; extra?: number }
  | { type: "noball"; batRuns?: number }
  | { type: "swapStrike" }
  | { type: "endOver" }
  | { type: "edit"; patch: MatchPatch }
  | { type: "swapTeams" }
  | { type: "startSecondInnings" }
  | { type: "reset" };

/** Everything persisted in storage under one key. */
export interface AppState {
  mode: Mode;
  matchId: string;
  matchUrl: string;
  match: MatchState;
  undo: MatchState[];
  demoStartedAt: number;
  updatedAt: string;
}
