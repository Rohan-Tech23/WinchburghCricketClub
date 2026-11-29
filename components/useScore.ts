"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScoreState } from "@/lib/types";

/**
 * Polls /api/score. Only updates state when the payload actually changes
 * (ignoring updatedAt) so React doesn't re-render needlessly. Errors are swallowed:
 * the last good score stays on screen.
 */
export interface PollStatus {
  ok: number;
  failed: number;
  lastError: string;
}

export function useScore(query = "", intervalMs = 5000) {
  const [score, setScore] = useState<ScoreState | null>(null);
  const [status, setStatus] = useState<PollStatus>({ ok: 0, failed: 0, lastError: "" });
  const sigRef = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    inflight.current?.abort();
    const ctrl = new AbortController();
    inflight.current = ctrl;
    try {
      const res = await fetch(`/api/score${query ? `?${query}` : ""}`, { cache: "no-store", signal: ctrl.signal });
      if (!res.ok) {
        setStatus((st) => ({ ...st, failed: st.failed + 1, lastError: `HTTP ${res.status}` }));
        return;
      }
      const data = (await res.json()) as ScoreState;
      if (typeof data?.runs !== "number") {
        setStatus((st) => ({ ...st, failed: st.failed + 1, lastError: "Bad response" }));
        return;
      }
      setStatus((st) => ({ ...st, ok: st.ok + 1 }));
      const sig = JSON.stringify({ ...data, updatedAt: "" });
      if (sig !== sigRef.current) {
        sigRef.current = sig;
        setScore(data);
      }
    } catch (err) {
      // network blip / aborted — keep showing the last score
      if ((err as Error)?.name !== "AbortError")
        setStatus((st) => ({ ...st, failed: st.failed + 1, lastError: String((err as Error)?.message ?? err) }));
    }
  }, [query]);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      await load();
      if (!stopped) timer.current = setTimeout(tick, intervalMs);
    };
    tick();
    return () => {
      stopped = true;
      if (timer.current) clearTimeout(timer.current);
      inflight.current?.abort();
    };
  }, [load, intervalMs]);

  return { score, status, refresh: load };
}
