/**
 * ============================================================================
 *  PlayHQ adapter — the ONLY file that knows about PlayHQ's API.
 * ============================================================================
 *
 * PlayHQ's public "game centre" pages are powered by a GraphQL endpoint. We call
 * it server-side (from /api/score) so there are no CORS problems in the browser.
 *
 * PlayHQ does not publish this API and may change it at any time. When the
 * overlay stops updating in PlayHQ mode:
 *
 *   1. Open the match's game centre page in Chrome during a live match.
 *   2. DevTools → Network → filter "graphql" → find the request that returns
 *      the live score (operationName is usually `gameViewSpectator`).
 *   3. Right-click → Copy → Copy as cURL.
 *   4. Paste the endpoint into  PLAYHQ_GRAPHQL_URL      (section ①)
 *      the relevant headers into PLAYHQ_HEADERS         (section ②)
 *      the "query" string into  GAME_VIEW_SPECTATOR_QUERY (section ③)
 *      and the variable name into buildVariables()      (section ④)
 *   5. If field names changed, adjust the path lists in section ⑤ — the parser
 *      already tries several common shapes, so often no change is needed.
 *
 * See README.md → "Updating the PlayHQ query" for a step-by-step guide.
 */
import type { BatterState, BowlerState, ScoreState } from "./types";

/* ① Endpoint ---------------------------------------------------------------- */
// UK / Cricket Scotland games live on PlayHQ's EU server (verified Nov 2026).
// (api.playhq.com is the Australian server; www.playhq.com blocks data-centre IPs.)
export const PLAYHQ_GRAPHQL_URL = process.env.PLAYHQ_GRAPHQL_URL || "https://api.euprod.playhq.com/graphql";

// Live ball-by-ball view used by the game-centre page (Nov 2026).
export const PLAYHQ_LIVE_URL = process.env.PLAYHQ_LIVE_URL || "https://spectator.euprod.playhq.com/graphql";

/* ② Headers — copy the non-cookie headers from the DevTools cURL here -------- */
const PLAYHQ_HEADERS: Record<string, string> = {
  "content-type": "application/json",
  accept: "application/json",
  origin: "https://www.playhq.com",
  referer: "https://www.playhq.com/",
  "user-agent": "Mozilla/5.0 (compatible; WCC-Scoreboard/1.0)",
  // PlayHQ routes requests by association "tenant". Check the value in DevTools.
  tenant: process.env.PLAYHQ_TENANT || "cricket-scotland",
};
// The live (spectator) server uses a short tenant code header instead.
const PLAYHQ_LIVE_HEADERS: Record<string, string> = {
  "content-type": "application/json",
  accept: "application/json",
  origin: "https://www.playhq.com",
  referer: "https://www.playhq.com/",
  "user-agent": PLAYHQ_HEADERS["user-agent"],
  "x-phq-tenant": process.env.PLAYHQ_TENANT_CODE || "csc",
};

/* ③ Query — verified against api.euprod.playhq.com (Nov 2026) -----------------
 * `discoverGame` is the scorecard data behind the public game-centre page.
 * If PlayHQ changes it, copy the new query from DevTools → Payload tab.
 */
const GAME_VIEW_SPECTATOR_QUERY = /* GraphQL */ `
  query gameViewSpectator($gameID: ID!) {
    discoverGame(gameID: $gameID) {
      id
      status { value }
      home { ... on DiscoverTeam { id name } }
      away { ... on DiscoverTeam { id name } }
      result {
        home { ...WccResult gameOutcomeDescription }
        away { ...WccResult }
      }
      statistics {
        home { coinTossWinningResult { preference } players { ...WccPlayer } }
        away { coinTossWinningResult { preference } players { ...WccPlayer } }
      }
    }
  }
  fragment WccResult on GameTeamResult {
    score
    periods { period { value } type closureStatus statistics { count type { value } } }
  }
  fragment WccPlayer on DiscoverPlayerStatistics {
    player { ... on DiscoverParticipant { profile { firstName lastName } } }
    periodStatistics { period { value } side status displayOrder statistics { count type { value } } }
  }
`;

const LIVE_GAME_QUERY = /* GraphQL */ `
  query gameViewLive($id: ID!) {
    game(id: $id) {
      id
      status
      statistics {
        home { coinTossWinningResult { preference } players { ...WccLivePlayer } }
        away { coinTossWinningResult { preference } players { ...WccLivePlayer } }
      }
      result {
        home { periods { period { value } role closureStatus statistics { type { value } count } } }
        away { periods { period { value } role closureStatus statistics { type { value } count } } }
        currentPeriod { value primarySide }
      }
    }
  }
  fragment WccLivePlayer on PlayerStatistics {
    id
    name
    periodStatistics { period { value } side type status displayOrder statistics { type { value } count } }
  }
`;

/* ④ Variables — must match the $variable name in the query above ------------- */
function buildVariables(matchId: string) {
  return { gameID: matchId }; // scorecard (discoverGame)
}
function buildLiveVariables(matchId: string) {
  return { id: matchId }; // live view (game)
}

/* ⑤ Response parsing -------------------------------------------------------- */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** Reads the first defined value among several dotted paths, e.g. pick(o, "score.runs", "runs"). */
function pick(obj: unknown, ...paths: string[]): unknown {
  for (const p of paths) {
    let cur: unknown = obj;
    for (const k of p.split(".")) cur = isObj(cur) ? cur[k] : undefined;
    if (cur !== undefined && cur !== null) return cur;
  }
  return undefined;
}
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : typeof v === "number" ? String(v) : d);
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObj) : []);
const nameOf = (v: unknown) => str(pick(v, "name", "displayName", "shortName", "fullName", "player.name", "profile.name"));

function oversString(v: unknown, balls?: unknown): string {
  if (typeof v === "string" && v) return v;
  if (typeof v === "number") return String(v);
  if (balls !== undefined) {
    const b = num(balls);
    return `${Math.floor(b / 6)}.${b % 6}`;
  }
  return "0.0";
}
/** "14.3" -> 87 legal balls */
const ballsFromOvers = (o: string) => {
  const [ov, b = "0"] = o.split(".");
  return num(ov) * 6 + num(b);
};

function ballLabel(b: Json | string): string {
  if (typeof b === "string") return b;
  const label = str(pick(b, "label", "display", "result", "short", "outcome"));
  if (label) return label;
  if (pick(b, "isWicket", "wicket") === true) return "W";
  const runs = num(pick(b, "runs", "totalRuns", "score"));
  const extra = str(pick(b, "extrasType", "extraType")).toLowerCase();
  if (extra.startsWith("w")) return `${runs || 1}wd`;
  if (extra.startsWith("n")) return `${runs || 1}nb`;
  if (extra.startsWith("lb") || extra.startsWith("leg")) return `${runs}lb`;
  if (extra.startsWith("b")) return `${runs}b`;
  return String(runs);
}

/* ---- PlayHQ "game" shape (live game centre) ---- */
type Stat = { type?: { value?: string }; count?: number };
type PeriodStat = { period?: { value?: string }; side?: string; status?: string; displayOrder?: number | null; statistics?: Stat[] };
type Player = { id?: string; name?: string; periodStatistics?: PeriodStat[] };
type TeamPeriod = { period?: { value?: string }; role?: string; statistics?: Stat[] };

const statOf = (list: Stat[] | undefined, key: string): number | undefined => {
  const hit = (list ?? []).find((x) => x?.type?.value === key);
  return typeof hit?.count === "number" ? hit.count : undefined;
};
/** PlayHQ sends overs as a decimal number (39.1) — normalise to "39.1". */
const fmtOvers = (n: number | undefined) => {
  if (n === undefined) return "0.0";
  const whole = Math.floor(n + 1e-9);
  return `${whole}.${Math.round((n - whole) * 10)}`;
};

/* ---- PlayHQ "discoverGame" shape (public scorecard) ---- */
type Side = "HOME" | "AWAY";
type DPlayer = { player?: { profile?: { firstName?: string; lastName?: string } }; periodStatistics?: PeriodStat[] };
type DPeriod = { period?: { value?: string }; type?: string; closureStatus?: string | null; statistics?: Stat[] };

function parseDiscoverGame(data: Json, matchId: string): ScoreState | null {
  const dg = data.discoverGame;
  if (!isObj(dg)) return null;
  const names: Record<Side, string> = { HOME: nameOf(pick(dg, "home")) || "Home", AWAY: nameOf(pick(dg, "away")) || "Away" };
  const other = (s: Side): Side => (s === "HOME" ? "AWAY" : "HOME");

  // Every team innings that has a score.
  const innings = (["HOME", "AWAY"] as Side[]).flatMap((side) =>
    (arr(pick(dg, `result.${side.toLowerCase()}.periods`)) as DPeriod[])
      .filter((p) => (p.type ?? "INNINGS") === "INNINGS" && statOf(p.statistics, "TOTAL_SCORE") !== undefined)
      .map((p) => ({ side, p })),
  );
  if (!innings.length) return null;

  // Current innings: the one still open; otherwise (match over) the chase; fallback fewest overs.
  let cur = innings.length === 1 ? innings[0] : innings.find((i) => !i.p.closureStatus);
  if (!cur || innings.filter((i) => !i.p.closureStatus).length > 1) {
    cur = [...innings].sort((x, y) => (statOf(x.p.statistics, "TOTAL_OVERS") ?? 0) - (statOf(y.p.statistics, "TOTAL_OVERS") ?? 0))[0];
  }
  const side = cur.side;
  const periodValue = cur.p.period?.value ?? "";
  const st = cur.p.statistics;
  const runs = statOf(st, "TOTAL_SCORE") ?? 0;
  const wickets = statOf(st, "TOTAL_OUTS") ?? 0;
  const overs = fmtOvers(statOf(st, "TOTAL_OVERS"));
  const legal = ballsFromOvers(overs);
  const overLimit = statOf(st, "REVISED_OVER_LIMIT") || statOf(st, "OVER_LIMIT") || 0;
  const firstInnings = innings.find((i) => i !== cur && i.side !== side);
  const target =
    statOf(st, "REVISED_TARGET") || statOf(st, "TARGET_SCORE") ||
    (firstInnings ? (statOf(firstInnings.p.statistics, "TOTAL_SCORE") ?? 0) + 1 : 0) || null;

  const players = (s: Side) => arr(pick(dg, `statistics.${s.toLowerCase()}.players`)) as DPlayer[];
  const pname = (p: DPlayer) => `${p.player?.profile?.firstName ?? ""} ${p.player?.profile?.lastName ?? ""}`.trim();
  const inningsStats = (p: DPlayer) => (p.periodStatistics ?? []).find((ps) => ps.side === side && ps.period?.value === periodValue);

  const batters: BatterState[] = players(side)
    .map((p) => ({ p, ps: inningsStats(p) }))
    .filter(({ ps }) => ps?.status === "NOT_OUT")
    .sort((a, b) => (a.ps?.displayOrder ?? 99) - (b.ps?.displayOrder ?? 99))
    .slice(0, 2)
    .map(({ p, ps }) => ({
      name: pname(p),
      runs: statOf(ps?.statistics, "TOTAL_RUNS") ?? 0,
      balls: statOf(ps?.statistics, "BALLS_FACED") ?? 0,
      onStrike: false, // not in PlayHQ's data
    }));

  // Bowler mid-over = the one whose overs aren't a whole number (e.g. 3.3).
  const bowlers = players(other(side))
    .map((p) => ({ p, ps: inningsStats(p), o: statOf(inningsStats(p)?.statistics, "OVERS") }))
    .filter((b) => b.o !== undefined);
  const curB = bowlers.find((b) => Math.round(((b.o ?? 0) % 1) * 10) > 0);
  const bowler: BowlerState = curB
    ? {
        name: pname(curB.p),
        overs: fmtOvers(curB.o),
        runs: statOf(curB.ps?.statistics, "RUNS") ?? 0,
        wickets: statOf(curB.ps?.statistics, "WICKETS") ?? 0,
      }
    : { name: "", overs: "0.0", runs: 0, wickets: 0 };

  const battingTeam = names[side];
  const bowlingTeam = names[other(side)];
  const isFinal = /FINAL|COMPLETE/i.test(str(pick(dg, "status.value")));
  const outcome = str(pick(dg, "result.home.gameOutcomeDescription", "result.away.gameOutcomeDescription"))
    .replace(/i18n:config\.units\.(\w+)/g, "$1");
  let statusText = "";
  if (isFinal && outcome) statusText = outcome;
  else if (target) {
    const need = target - runs;
    const ballsLeft = overLimit ? Math.max(0, overLimit * 6 - legal) : 0;
    statusText = need <= 0 ? `${battingTeam} won` : ballsLeft ? `Need ${need} off ${ballsLeft} balls` : `Need ${need} to win`;
  } else {
    for (const s of ["HOME", "AWAY"] as Side[]) {
      const pref = str(pick(dg, `statistics.${s.toLowerCase()}.coinTossWinningResult.preference`)).toLowerCase();
      if (pref) statusText = `${names[s]} won the toss and elected to ${pref}`;
    }
  }

  const ballsLeft = overLimit ? overLimit * 6 - legal : 0;
  return {
    mode: "playhq",
    matchId,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    overs,
    target,
    runRate: legal ? ((runs * 6) / legal).toFixed(2) : "0.00",
    requiredRate: target && target > runs && ballsLeft > 0 ? (((target - runs) * 6) / ballsLeft).toFixed(2) : null,
    innings: target ? 2 : 1,
    batters,
    bowler,
    recentBalls: [],
    statusText,
    updatedAt: new Date().toISOString(),
  };
}

/* ---- PlayHQ live "game" shape (used if you swap in the live-view query) ---- */
function parsePlayHQGame(data: Json, matchId: string): ScoreState | null {
  const g = data.game as Json | undefined;
  if (!isObj(g)) return null;
  const dg = isObj(data.discoverGame) ? data.discoverGame : {};
  const names = { HOME: nameOf(pick(dg, "home")) || "Home", AWAY: nameOf(pick(dg, "away")) || "Away" };
  const result = isObj(g.result) ? g.result : {};
  const stats = isObj(g.statistics) ? g.statistics : {};

  // Which side is batting, and in which period (FIRST_INNINGS / SECOND_INNINGS)?
  const cp = isObj(result.currentPeriod) ? result.currentPeriod : {};
  let side = str(cp.primarySide).toUpperCase() as "HOME" | "AWAY" | "";
  let periodValue = str(cp.value);
  const battingPeriod = (s: "HOME" | "AWAY") =>
    arr(pick(result, `${s.toLowerCase()}.periods`)).find(
      (p) => (p as TeamPeriod).role === "BATTING" && (!periodValue || (p as TeamPeriod).period?.value === periodValue),
    ) as TeamPeriod | undefined;
  if (side !== "HOME" && side !== "AWAY") {
    side = battingPeriod("AWAY")?.statistics?.length ? "AWAY" : "HOME";
  }
  const bp = battingPeriod(side);
  if (!bp) return null;
  if (!periodValue) periodValue = bp.period?.value ?? "";
  const otherSide = side === "HOME" ? "AWAY" : "HOME";

  const runs = statOf(bp.statistics, "TOTAL_SCORE");
  if (runs === undefined) return null;
  const wickets = statOf(bp.statistics, "TOTAL_OUTS") ?? 0;
  const oversNum = statOf(bp.statistics, "TOTAL_OVERS");
  const overs = fmtOvers(oversNum);
  const legal = ballsFromOvers(overs);
  const overLimit = statOf(bp.statistics, "OVER_LIMIT") ?? 0;
  const target = statOf(bp.statistics, "TARGET_SCORE") || null;

  // Per-player stats for this innings are tagged with the BATTING side.
  const inningsStats = (p: Player) =>
    (p.periodStatistics ?? []).find((ps) => ps.period?.value === periodValue && ps.side === side);
  const players = (s: "HOME" | "AWAY") => arr(pick(stats, `${s.toLowerCase()}.players`)) as Player[];

  const batters: BatterState[] = players(side)
    .map((p) => ({ p, ps: inningsStats(p) }))
    .filter(({ ps }) => ps?.status === "NOT_OUT")
    .sort((a, b) => (a.ps?.displayOrder ?? 99) - (b.ps?.displayOrder ?? 99))
    .slice(0, 2)
    .map(({ p, ps }) => ({
      name: str(p.name),
      runs: statOf(ps?.statistics, "CURRENT_RUNS") ?? statOf(ps?.statistics, "TOTAL_RUNS") ?? 0,
      balls: statOf(ps?.statistics, "CURRENT_BALLS_FACED") ?? statOf(ps?.statistics, "BALLS_FACED") ?? 0,
      onStrike: false, // PlayHQ doesn't expose the striker in this data
    }));

  // Current bowler = the fielding player with balls bowled in the current over.
  const bowling = players(otherSide)
    .map((p) => ({ p, ps: inningsStats(p) }))
    .filter(({ ps }) => statOf(ps?.statistics, "OVERS") !== undefined);
  const cur = bowling.find(({ ps }) => (statOf(ps?.statistics, "CURRENT_BALLS") ?? 0) > 0);
  const bowler: BowlerState = cur
    ? {
        name: str(cur.p.name),
        overs: fmtOvers(statOf(cur.ps?.statistics, "OVERS")),
        runs: statOf(cur.ps?.statistics, "RUNS") ?? 0,
        wickets: statOf(cur.ps?.statistics, "WICKETS") ?? 0,
      }
    : { name: "", overs: "0.0", runs: 0, wickets: 0 };

  const battingTeam = names[side];
  const bowlingTeam = names[otherSide];
  let statusText = "";
  const gameStatus = str(g.status).toUpperCase();
  if (target) {
    const need = target - runs;
    const ballsLeft = overLimit ? Math.max(0, overLimit * 6 - legal) : 0;
    if (need <= 0) statusText = `${battingTeam} won`;
    else if (gameStatus === "FINAL" || gameStatus === "COMPLETED") statusText = `${bowlingTeam} won by ${need - 1} runs`;
    else statusText = ballsLeft ? `Need ${need} off ${ballsLeft} balls` : `Need ${need} to win`;
  } else {
    for (const s of ["HOME", "AWAY"] as const) {
      const pref = str(pick(stats, `${s.toLowerCase()}.coinTossWinningResult.preference`)).toLowerCase();
      if (pref) statusText = `${names[s]} won the toss and elected to ${pref}`;
    }
  }

  const ballsLeft = overLimit ? overLimit * 6 - legal : 0;
  return {
    mode: "playhq",
    matchId,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    overs,
    target,
    runRate: legal ? ((runs * 6) / legal).toFixed(2) : "0.00",
    requiredRate: target && target > runs && ballsLeft > 0 ? (((target - runs) * 6) / ballsLeft).toFixed(2) : null,
    innings: target ? 2 : 1,
    batters,
    bowler,
    recentBalls: [], // not in PlayHQ's game data
    statusText,
    updatedAt: new Date().toISOString(),
  };
}

export function parseGame(data: unknown, matchId: string): ScoreState | null {
  if (isObj(data) && isObj(data.discoverGame) && pick(data, "discoverGame.result")) return parseDiscoverGame(data, matchId);
  if (isObj(data) && isObj(data.game)) return parsePlayHQGame(data, matchId);
  // Fallback: generic shapes. The game object: data.gameViewSpectator, or whatever the first root field is.
  const root = isObj(data) ? data : {};
  const game = pick(root, "gameViewSpectator", "discoverGame", "game") ?? Object.values(root).find(isObj);
  if (!isObj(game)) return null;

  const inningsList = arr(pick(game, "innings", "scorecard.innings", "liveScore.innings", "score.innings"));
  if (!inningsList.length) return null;
  const inn =
    inningsList.find((i) => pick(i, "isCurrent", "current", "inProgress") === true) ??
    inningsList[inningsList.length - 1];

  const runs = pick(inn, "runs", "score.runs", "total.runs", "totalRuns");
  if (runs === undefined) return null; // empty / not started → treat as no data

  const teams = arr(pick(game, "teams"));
  const home = nameOf(pick(game, "home")) || nameOf(teams[0]);
  const away = nameOf(pick(game, "away")) || nameOf(teams[1]);
  const battingTeam = nameOf(pick(inn, "battingTeam", "team")) || home || "Batting";
  const bowlingTeam = nameOf(pick(inn, "bowlingTeam")) || (battingTeam === home ? away : home) || "Bowling";

  const overs = oversString(pick(inn, "overs", "score.overs", "total.overs"), pick(inn, "balls", "legalBalls"));
  const legal = ballsFromOvers(overs);
  const r = num(runs);
  const innNumber = num(pick(inn, "number", "inningsNumber"), inningsList.indexOf(inn) + 1);
  const firstInnRuns = innNumber >= 2 && inningsList[0] !== inn ? num(pick(inningsList[0], "runs", "score.runs")) : null;
  const target = num(pick(inn, "target"), 0) || (firstInnRuns !== null ? firstInnRuns + 1 : 0) || null;

  const batters: BatterState[] = arr(pick(inn, "batters", "batting", "battingLines", "currentBatters"))
    .filter((b) => pick(b, "isOut", "out", "dismissed") !== true && !str(pick(b, "dismissal", "howOut")))
    .slice(-2)
    .map((b) => ({
      name: nameOf(b),
      runs: num(pick(b, "runs", "score")),
      balls: num(pick(b, "balls", "ballsFaced")),
      onStrike: pick(b, "onStrike", "isOnStrike", "striker") === true,
    }));

  const bowlers = arr(pick(inn, "bowlers", "bowling", "bowlingLines"));
  const cb = bowlers.find((b) => pick(b, "isCurrent", "current", "isBowling") === true) ?? bowlers[bowlers.length - 1];
  const bowler: BowlerState = {
    name: cb ? nameOf(cb) : "",
    overs: cb ? oversString(pick(cb, "overs"), pick(cb, "balls")) : "0.0",
    runs: cb ? num(pick(cb, "runs", "runsConceded")) : 0,
    wickets: cb ? num(pick(cb, "wickets")) : 0,
  };

  const rawBalls = pick(inn, "recentBalls", "currentOver.balls", "balls", "deliveries");
  const recentBalls = (Array.isArray(rawBalls) ? rawBalls : [])
    .filter((b): b is Json | string => isObj(b) || typeof b === "string")
    .map(ballLabel)
    .slice(-6);

  let statusText = str(pick(game, "statusText", "result", "resultText", "status.text"));
  if (!statusText && target && innNumber >= 2) {
    const need = target - r;
    const maxOvers = num(pick(game, "maxOvers", "overs", "format.overs"), 0);
    statusText = need > 0 ? (maxOvers ? `Need ${need} off ${Math.max(0, maxOvers * 6 - legal)} balls` : `Need ${need} to win`) : "";
  }

  return {
    mode: "playhq",
    matchId,
    battingTeam,
    bowlingTeam,
    runs: r,
    wickets: num(pick(inn, "wickets", "score.wickets", "total.wickets")),
    overs,
    target: innNumber >= 2 ? target : null,
    runRate: legal ? ((r * 6) / legal).toFixed(2) : "0.00",
    innings: innNumber >= 2 ? 2 : 1,
    batters,
    bowler,
    recentBalls,
    statusText,
    updatedAt: new Date().toISOString(),
  };
}

/* Fetch --------------------------------------------------------------------- */

type GqlResult = { status: number; text: string; json?: { data?: Json; errors?: { message?: string }[] } };

async function gql(url: string, headers: Record<string, string>, operationName: string, query: string, variables: Record<string, string>): Promise<GqlResult> {
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ operationName, query, variables }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let json: GqlResult["json"];
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, text, json };
}

/** Fetches the live view and the scorecard in parallel and merges them. */
export async function fetchBoth(matchId: string) {
  const [live, card] = await Promise.allSettled([
    gql(PLAYHQ_LIVE_URL, PLAYHQ_LIVE_HEADERS, "gameViewLive", LIVE_GAME_QUERY, buildLiveVariables(matchId)),
    gql(PLAYHQ_GRAPHQL_URL, PLAYHQ_HEADERS, "gameViewSpectator", GAME_VIEW_SPECTATOR_QUERY, buildVariables(matchId)),
  ]);
  return { live, card };
}

function combine(matchId: string, live?: GqlResult, card?: GqlResult): ScoreState | null {
  const dg = card?.json?.data?.discoverGame;
  const g = live?.json?.data?.game;
  const final = /FINAL|COMPLETE/i.test(str(pick(dg, "status.value")));
  // Prefer the live view while play is on (it knows the current bowler); the scorecard once finished.
  if (isObj(g) && !final) {
    const s = parsePlayHQGame({ game: g, discoverGame: dg ?? {} }, matchId);
    if (s) return s;
  }
  if (isObj(dg)) return parseDiscoverGame({ discoverGame: dg }, matchId);
  return null;
}

/** Fetches and normalises a live score. Returns null when PlayHQ has no usable data; throws if both sources fail. */
export async function fetchPlayHQScore(matchId: string): Promise<ScoreState | null> {
  if (!matchId) return null;
  const { live, card } = await fetchBoth(matchId);
  const l = live.status === "fulfilled" ? live.value : undefined;
  const c = card.status === "fulfilled" ? card.value : undefined;
  if (!l?.json?.data && !c?.json?.data) {
    throw new Error(`PlayHQ unavailable (live ${l?.status ?? "error"}, scorecard ${c?.status ?? "error"})`);
  }
  return combine(matchId, l, c);
}

export interface PlayHQDiagnosis {
  ok: boolean;
  endpoint: string;
  httpStatus: number | null;
  /** Plain-English explanation for the admin panel. */
  message: string;
  /** First part of PlayHQ's raw response, to help update the query/parser. */
  rawSnippet: string;
  parsed: ScoreState | null;
}

const describe = (name: string, r: PromiseSettledResult<GqlResult>) => {
  if (r.status === "rejected") return `${name}: could not connect (${(r.reason as Error)?.message ?? "error"})`;
  const v = r.value;
  if (v.status === 403 && /cloudfront|request blocked/i.test(v.text)) return `${name}: blocked by PlayHQ firewall (403)`;
  if (v.json?.errors?.length && !v.json.data) return `${name}: GraphQL error — ${v.json.errors[0]?.message ?? "unknown"}`;
  if (v.status >= 400) return `${name}: HTTP ${v.status}`;
  return `${name}: OK`;
};

/** Used by the admin "Test PlayHQ connection" button: never throws, reports what happened. */
export async function diagnosePlayHQ(matchId: string): Promise<PlayHQDiagnosis> {
  const base = { endpoint: `${PLAYHQ_LIVE_URL} + ${PLAYHQ_GRAPHQL_URL}`, httpStatus: null, rawSnippet: "", parsed: null };
  if (!matchId) return { ...base, ok: false, message: "No match ID saved yet." };
  const { live, card } = await fetchBoth(matchId);
  const l = live.status === "fulfilled" ? live.value : undefined;
  const c = card.status === "fulfilled" ? card.value : undefined;
  const parsed = combine(matchId, l, c);
  const detail = `${describe("Live", live)} · ${describe("Scorecard", card)}`;
  const out = {
    ...base,
    httpStatus: l?.status ?? c?.status ?? null,
    rawSnippet: `LIVE:\n${(l?.text ?? "").slice(0, 1200)}\n\nSCORECARD:\n${(c?.text ?? "").slice(0, 1200)}`,
  };
  return parsed
    ? { ...out, ok: true, parsed, message: `Connected — ${parsed.battingTeam} ${parsed.runs}/${parsed.wickets} (${parsed.overs} ov). ${detail}` }
    : { ...out, ok: false, message: `No score found. ${detail}` };
}

export { extractMatchId } from "./match-id";
