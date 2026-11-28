import { NextResponse, type NextRequest } from "next/server";
import { checkPin, adminPin } from "@/lib/auth";
import { loadState, saveState, storageKind } from "@/lib/store";
import { applyAction } from "@/lib/engine";
import { extractMatchId } from "@/lib/match-id";
import { diagnosePlayHQ } from "@/lib/playhq";
import type { AppState, ScoringAction } from "@/lib/types";

export const dynamic = "force-dynamic";

const UNDO_LIMIT = 20;
const SCORING_TYPES = new Set<ScoringAction["type"]>([
  "runs", "wicket", "wide", "noball", "swapStrike", "endOver", "edit", "swapTeams", "startSecondInnings", "reset",
]);

type Body =
  | { action: "login" }
  | { action: "getState" }
  | { action: "setMode"; mode: AppState["mode"] }
  | { action: "setMatch"; matchUrl: string }
  | { action: "score"; op: ScoringAction }
  | { action: "undo" }
  | { action: "restartDemo" }
  | { action: "testPlayhq" };

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

const view = (state: AppState) => ({ ok: true, state, storage: storageKind });

/**
 * POST /api/admin
 * Header: x-admin-pin: <ADMIN_PIN>
 * Body:   { action: "login" | "getState" | "setMode" | "setMatch" | "score" | "undo" | "restartDemo", ... }
 */
export async function POST(req: NextRequest) {
  if (!adminPin()) return json({ ok: false, error: "ADMIN_PIN is not configured on the server." }, 500);

  if (!checkPin(req.headers.get("x-admin-pin"))) {
    await new Promise((r) => setTimeout(r, 600)); // slow down brute-force attempts
    return json({ ok: false, error: "Wrong PIN" }, 401);
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const state = await loadState();

  switch (body.action) {
    case "login":
    case "getState":
      return json(view(state));

    case "setMode": {
      if (!["playhq", "manual", "demo"].includes(body.mode)) return json({ ok: false, error: "Bad mode" }, 400);
      const next: AppState = { ...state, mode: body.mode };
      if (body.mode === "demo" && state.mode !== "demo") next.demoStartedAt = Date.now();
      return json(view(await saveState(next)));
    }

    case "setMatch": {
      const matchUrl = String(body.matchUrl ?? "").trim().slice(0, 500);
      const matchId = extractMatchId(matchUrl);
      if (!matchId) return json({ ok: false, error: "Couldn't find a match ID in that URL" }, 400);
      return json(view(await saveState({ ...state, matchUrl, matchId })));
    }

    case "score": {
      const op = body.op;
      if (!op || !SCORING_TYPES.has(op.type)) return json({ ok: false, error: "Bad action" }, 400);
      const match = applyAction(state.match, op);
      const undo = [...state.undo, state.match].slice(-UNDO_LIMIT);
      return json(view(await saveState({ ...state, match, undo })));
    }

    case "undo": {
      if (!state.undo.length) return json({ ...view(state), info: "Nothing to undo" });
      const undo = [...state.undo];
      const match = undo.pop()!;
      return json(view(await saveState({ ...state, match, undo })));
    }

    case "testPlayhq":
      return json({ ...view(state), diagnosis: await diagnosePlayHQ(state.matchId) });

    case "restartDemo":
      return json(view(await saveState({ ...state, mode: "demo", demoStartedAt: Date.now() })));

    default:
      return json({ ok: false, error: "Unknown action" }, 400);
  }
}
