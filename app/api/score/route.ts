import { NextResponse, type NextRequest } from "next/server";
import { resolveScore } from "@/lib/score";
import { extractMatchId } from "@/lib/match-id";

export const dynamic = "force-dynamic";

/**
 * GET /api/score
 *   ?matchId=<PlayHQ id or URL>  — fetch that PlayHQ match regardless of the saved mode
 *   ?mode=demo|manual|playhq      — force a mode (handy for testing)
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const matchId = q.get("matchId") ? extractMatchId(q.get("matchId")!) : null;
  try {
    const score = await resolveScore({ matchId, mode: q.get("mode") });
    return NextResponse.json(score, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (err) {
    console.error("[api/score]", err);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
