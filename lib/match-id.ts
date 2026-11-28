/**
 * Extracts a PlayHQ game ID from a pasted URL (or returns the input if it's already an ID).
 * Client-safe so the admin panel can show the extracted ID as you type.
 *
 * Handles e.g.
 *   https://www.playhq.com/cricket-scotland/org/winchburgh-cricket-club/.../game-centre/7b1e2c3d
 *   https://www.playhq.com/.../game-centre/0b2f...-uuid.../scorecard
 *   7b1e2c3d-1234-4abc-9def-0123456789ab
 */
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function extractMatchId(input: string): string {
  const raw = (input || "").trim();
  if (!raw) return "";

  const uuid = raw.match(UUID_RE);
  if (uuid) return uuid[0].toLowerCase();

  let path = raw;
  try {
    path = new URL(raw).pathname;
  } catch {
    // not a URL — treat as a path or bare ID
  }
  const segments = path.split(/[/?#]/).filter(Boolean);

  // Prefer the segment right after "game-centre" / "game" / "match"
  const markers = ["game-centre", "game-center", "games", "game", "match", "matches"];
  for (let i = 0; i < segments.length - 1; i++) {
    if (markers.includes(segments[i].toLowerCase())) return segments[i + 1];
  }

  // Otherwise the last segment that looks like an ID (skip trailing words like "scorecard")
  const tail = [...segments].reverse().find((s) => /^[0-9a-z_-]{6,}$/i.test(s) && /\d/.test(s));
  return tail ?? segments[segments.length - 1] ?? "";
}
