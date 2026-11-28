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
// api.playhq.com/graphql is reachable from cloud servers (verified Nov 2026).
// spectator.playhq.com returns 404, and www.playhq.com blocks data-centre IPs.
export const PLAYHQ_GRAPHQL_URL = process.env.PLAYHQ_GRAPHQL_URL || "https://api.playhq.com/graphql";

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

/* ③ Query — paste the updated `gameViewSpectator` query here ----------------- */
const GAME_VIEW_SPECTATOR_QUERY = /* GraphQL */ `
  query gameViewSpectator($gameId: ID!) {
    gameViewSpectator(gameId: $gameId) {
      id
      status
      statusText
      result
      teams { id name }
      home { id name }
      away { id name }
      innings {
        number
        isCurrent
        battingTeam { id name }
        bowlingTeam { id name }
        runs
        wickets
        overs
        balls
        target
        batters { name runs balls onStrike isOut }
        bowlers { name overs runs wickets isCurrent }
        recentBalls { label runs isWicket extrasType }
      }
    }
  }
`;

/* ④ Variables — rename the key if PlayHQ's query uses e.g. `gameID` ---------- */
function buildVariables(matchId: string) {
  return { gameId: matchId };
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

function parseGame(data: unknown, matchId: string): ScoreState | null {
  // The game object: data.gameViewSpectator, or whatever the first root field is.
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

async function postQuery(matchId: string): Promise<Response> {
  return fetch(PLAYHQ_GRAPHQL_URL, {
    method: "POST",
    headers: PLAYHQ_HEADERS,
    body: JSON.stringify({
      operationName: "gameViewSpectator",
      query: GAME_VIEW_SPECTATOR_QUERY,
      variables: buildVariables(matchId),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
}

/** Fetches and normalises a live score. Returns null when PlayHQ has no usable data; throws on network errors. */
export async function fetchPlayHQScore(matchId: string): Promise<ScoreState | null> {
  if (!matchId) return null;
  const res = await postQuery(matchId);
  if (!res.ok) throw new Error(`PlayHQ HTTP ${res.status}`);
  const json = (await res.json()) as { data?: unknown; errors?: { message?: string }[] };
  if (json.errors?.length && !json.data) throw new Error(`PlayHQ: ${json.errors[0]?.message ?? "GraphQL error"}`);
  return parseGame(json.data, matchId);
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

/** Used by the admin "Test PlayHQ connection" button: never throws, reports what happened. */
export async function diagnosePlayHQ(matchId: string): Promise<PlayHQDiagnosis> {
  const base = { endpoint: PLAYHQ_GRAPHQL_URL, httpStatus: null, rawSnippet: "", parsed: null };
  if (!matchId) return { ...base, ok: false, message: "No match ID saved yet." };
  let res: Response;
  try {
    res = await postQuery(matchId);
  } catch (err) {
    return { ...base, ok: false, message: `Could not reach PlayHQ: ${(err as Error).message}` };
  }
  const text = await res.text().catch(() => "");
  const out = { ...base, httpStatus: res.status, rawSnippet: text.slice(0, 2000) };
  if (res.status === 403 && /cloudfront|request blocked/i.test(text)) {
    return { ...out, ok: false, message: "PlayHQ's firewall blocked this server (HTTP 403). PlayHQ Auto can't work from this host — use Manual mode." };
  }
  if (!res.ok) return { ...out, ok: false, message: `PlayHQ answered HTTP ${res.status}. The endpoint or headers in lib/playhq.ts probably need updating.` };
  let json: { data?: unknown; errors?: { message?: string }[] };
  try {
    json = JSON.parse(text);
  } catch {
    return { ...out, ok: false, message: "PlayHQ didn't return JSON — the endpoint URL is probably wrong." };
  }
  if (json.errors?.length && !json.data) {
    return { ...out, ok: false, message: `GraphQL error: ${json.errors[0]?.message ?? "unknown"}. Paste the latest query from DevTools into lib/playhq.ts.` };
  }
  const parsed = parseGame(json.data, matchId);
  return parsed
    ? { ...out, ok: true, parsed, message: `Connected. ${parsed.battingTeam} ${parsed.runs}/${parsed.wickets} (${parsed.overs} ov).` }
    : { ...out, ok: false, message: "PlayHQ answered, but no live score was found (match not started, or field names changed — see section ⑤ of lib/playhq.ts)." };
}

export { extractMatchId } from "./match-id";
