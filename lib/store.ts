/**
 * Tiny persistence layer: Upstash Redis when configured, in-memory otherwise.
 *
 * On Vercel each serverless instance has its own memory, so Redis is required in
 * production for the admin panel and overlay to see the same state. Locally the
 * in-memory fallback "just works" with no setup.
 */
import { Redis } from "@upstash/redis";
import type { AppState } from "./types";
import { newMatch } from "./engine";

const STATE_KEY = "wcc:state";
const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

const redis = url && token ? new Redis({ url, token }) : null;
export const storageKind: "redis" | "memory" = redis ? "redis" : "memory";

// Survives Next.js hot reloads in dev.
const g = globalThis as unknown as { __wccMem?: Map<string, unknown> };
const mem = (g.__wccMem ??= new Map<string, unknown>());

export async function kvGet<T>(key: string): Promise<T | null> {
  if (!redis) return (mem.get(key) as T | undefined) ?? null;
  return (await redis.get<T>(key)) ?? null;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  if (!redis) {
    mem.set(key, structuredClone(value));
    return;
  }
  await redis.set(key, value);
}

export function defaultState(): AppState {
  return {
    mode: "demo",
    matchId: "",
    matchUrl: "",
    match: newMatch({ statusNote: "Winchburgh CC won the toss and elected to bat" }),
    undo: [],
    demoStartedAt: Date.now(),
    updatedAt: new Date().toISOString(),
  };
}

export async function loadState(): Promise<AppState> {
  try {
    const s = await kvGet<AppState>(STATE_KEY);
    if (s && s.match) return { ...defaultState(), ...s };
  } catch (err) {
    console.error("[store] load failed", err);
  }
  return defaultState();
}

export async function saveState(state: AppState): Promise<AppState> {
  const next = { ...state, updatedAt: new Date().toISOString() };
  await kvSet(STATE_KEY, next);
  return next;
}
