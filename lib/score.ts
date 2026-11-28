/** Resolves the public ScoreState for the current mode, with PlayHQ caching + stale fallback. */
import type { AppState, Mode, ScoreState } from "./types";
import { loadState, kvGet, kvSet } from "./store";
import { toScoreState } from "./engine";
import { demoScore } from "./demo";
import { fetchPlayHQScore } from "./playhq";

const PLAYHQ_MIN_INTERVAL_MS = 4000;
const cacheKey = (id: string) => `wcc:playhq:${id}`;

// Per-instance cache: throttles PlayHQ calls and avoids redundant Redis writes.
const g = globalThis as unknown as { __wccPhq?: Map<string, { at: number; score: ScoreState }> };
const memCache = (g.__wccPhq ??= new Map());

const sig = (s: ScoreState) => JSON.stringify({ ...s, updatedAt: "" });

async function playhqScore(matchId: string, state: AppState): Promise<ScoreState> {
  const hit = memCache.get(matchId);
  if (hit && Date.now() - hit.at < PLAYHQ_MIN_INTERVAL_MS) return hit.score;

  try {
    const fresh = await fetchPlayHQScore(matchId);
    if (fresh) {
      const changed = !hit || sig(hit.score) !== sig(fresh);
      memCache.set(matchId, { at: Date.now(), score: fresh });
      if (changed) await kvSet(cacheKey(matchId), fresh).catch(() => {});
      return fresh;
    }
  } catch (err) {
    console.warn("[playhq] fetch failed:", (err as Error).message);
  }

  // Failure or empty → last known good score, flagged stale.
  const last = hit?.score ?? (await kvGet<ScoreState>(cacheKey(matchId)).catch(() => null));
  if (last) {
    memCache.set(matchId, { at: Date.now(), score: last });
    return { ...last, stale: true };
  }
  // Nothing ever fetched: show a neutral board using the configured team names.
  return { ...toScoreState({ ...state.match, recentBalls: [] }, "playhq", matchId, new Date().toISOString()), statusText: "", stale: true };
}

export async function resolveScore(opts: { matchId?: string | null; mode?: string | null } = {}): Promise<ScoreState> {
  const state = await loadState();
  const override = opts.mode === "demo" || opts.mode === "manual" || opts.mode === "playhq" ? (opts.mode as Mode) : null;
  const mode: Mode = override ?? (opts.matchId ? "playhq" : state.mode);

  switch (mode) {
    case "demo":
      return demoScore(Date.now(), state.demoStartedAt);
    case "manual":
      return toScoreState(state.match, "manual", state.matchId || "manual", state.updatedAt);
    case "playhq": {
      const id = opts.matchId || state.matchId;
      if (!id) return { ...toScoreState(state.match, "playhq", "", state.updatedAt), statusText: "", stale: true };
      return playhqScore(id, state);
    }
  }
}
