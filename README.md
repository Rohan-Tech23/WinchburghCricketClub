# Winchburgh CC — Live Stream Scoreboard

A lightweight Next.js app (App Router, TypeScript, Tailwind) that gives Winchburgh Cricket Club's Facebook Live streams a TV-style scoreboard overlay. Runs free on Vercel's Hobby tier.

| URL | What it is |
| --- | --- |
| `/overlay` | Transparent lower-third scoreboard. Add it as a **Web Page Widget** in PRISM Live Studio |
| `/admin` | Mobile admin panel (PIN protected): mode switcher, PlayHQ match picker, manual scoring pad |
| `GET /api/score` | Current score JSON. Optional `?matchId=<id or PlayHQ URL>` or `?mode=demo\|manual\|playhq` |
| `POST /api/admin` | Admin actions. Requires the `x-admin-pin` header |

**Modes**
- **PlayHQ Auto**: polls PlayHQ's GraphQL API server-side. If PlayHQ fails or returns nothing, the last good score stays up and is flagged `stale: true` (a small amber dot on the badge; viewers never see an error).
- **Manual**: score ball by ball from your phone (0/1/2/3/4/6, Wicket, Wide, No Ball, Swap Strike, End Over, Undo with the last 20 actions).
- **Demo**: a simulated Winchburgh CC chase, one ball every 4 seconds. Use it to test PRISM before match day.

---

## 1. Run locally

```bash
npm install && npm run dev
```

Open http://localhost:3000/admin (PIN **1234** in local dev) and http://localhost:3000/overlay.
Without Redis env vars, state is kept in memory, so no setup is needed.

To test on your iPhone on the same Wi-Fi, run `npm run dev -- -H 0.0.0.0` and open `http://<your-computer-ip>:3000/overlay`.

Other scripts: `npm run build`, `npm run typecheck`.

## 2. Deploy free to Vercel + Upstash Redis

1. Push this repo to GitHub, then on https://vercel.com choose **Add New → Project** and import it. The defaults are fine (Next.js preset).
2. **Add Redis (free):** in the Vercel project go to **Storage → Create / Connect → Upstash (Redis)** and pick the free plan.
   This injects `KV_REST_API_URL` / `KV_REST_API_TOKEN`, which the app reads automatically.
   *Or* create a database at https://console.upstash.com and add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` yourself under **Settings → Environment Variables**.
3. Add **`ADMIN_PIN`** under **Settings → Environment Variables**. It is **required in production**: without it the admin API refuses every request. Use more than 4 digits.
4. Redeploy. Open `https://<your-app>.vercel.app/admin`, log in, tap **Copy Overlay URL**, and paste it into PRISM:
   **PRISM → Widgets → Web Page → paste URL**, then stretch the widget to the full 16:9 frame. The page background is transparent.

> Why Redis? Vercel runs each request on short-lived serverless instances, so in-memory state isn't shared between the admin panel and the overlay. If you forget Redis, the admin panel shows a warning banner.

**Free-tier usage:** each overlay poll (every 5s) is one Redis read, which is about 3k reads over a 4-hour match. That is far below Upstash's free monthly allowance. PlayHQ results are only written to Redis when the score changes. Close the overlay when you aren't streaming.

Optional env vars (see `.env.example`): `PLAYHQ_GRAPHQL_URL`, `PLAYHQ_TENANT`.

## 3. Updating the PlayHQ query (when PlayHQ changes its API)

PlayHQ doesn't publish this API, so it can change without notice. **All PlayHQ-specific code is in `lib/playhq.ts`**, with numbered sections ① to ⑤.

Match links look like
`https://www.playhq.com/uk/cricket-scotland/org/east-of-scotland-cricket-association/.../game-centre/a7a15c0c`.
Paste the whole link into the admin panel; the ID (`a7a15c0c`) is extracted automatically.

**Verified working (Nov 2026)** from a cloud server, using two PlayHQ sources fetched in parallel:
- **Live view:** `https://spectator.euprod.playhq.com/graphql` (header `x-phq-tenant: csc`, query `game(id:)`). Gives the score, the batters at the crease and the current bowler.
- **Scorecard:** `https://api.euprod.playhq.com/graphql` (header `tenant: cricket-scotland`, query `discoverGame(gameID:)`). Gives team names, the result once finished, and is the fallback if the live view fails.

`www.playhq.com` blocks data-centre IPs, but these two API hosts don't. PlayHQ doesn't publish ball-by-ball or striker data, so the ball pills and the `*` only appear in Manual and Demo modes. If it stops working, **Admin → PlayHQ Auto → Test PlayHQ connection** shows which source failed and why.

1. During a live match, open the game centre page on playhq.com in **Chrome**.
2. Open **DevTools** (⌥⌘I / F12) → **Network** tab → type `graphql` in the filter box. Reload if nothing shows.
3. Click requests until you find the one whose **Response** has the live score (runs, wickets, batters). Its payload `operationName` is usually `gameViewSpectator`.
4. Right-click it → **Copy → Copy as cURL**, and paste it into a text editor.
5. Copy across into `lib/playhq.ts`:
   - The URL after `curl` → **①** `PLAYHQ_GRAPHQL_URL` (or set the env var)
   - The `-H` headers such as `tenant`, `origin` and any API key header → **②** `PLAYHQ_HEADERS`. Don't copy cookies.
   - The `"query"` string from `--data-raw` → **③** `GAME_VIEW_SPECTATOR_QUERY`. Unescape `\n` and `\"`.
   - The variable name from `"variables"` (e.g. `gameID`) → **④** `buildVariables()`
6. Copy one full response from the **Response** tab too. If its field names differ, add them to the path lists in **⑤** `parseGame()`. Each `pick(obj, "a", "b.c")` call tries several names, so usually you only add one alias.
7. Test with `curl "http://localhost:3000/api/score?matchId=<paste the match URL>"`, then commit and push. Vercel redeploys automatically.

## Project layout

```
app/
  overlay/        transparent broadcast overlay (+ layout forcing transparent bg)
  admin/          mobile admin panel
  api/score/      GET current score
  api/admin/      POST admin actions (PIN protected)
components/
  Scoreboard.tsx  the lower-third bar (shared by overlay + admin preview)
  useScore.ts     flicker-free polling hook
lib/
  types.ts        ScoreState & friends
  engine.ts       pure scoring engine (manual mode + demo)
  demo.ts         deterministic demo match simulator
  playhq.ts       PlayHQ GraphQL adapter (the only PlayHQ-aware file)
  match-id.ts     extract a match ID from a PlayHQ URL
  score.ts        picks the right source per mode; PlayHQ caching + stale fallback
  store.ts        Upstash Redis with in-memory fallback
  auth.ts         ADMIN_PIN check
```

The previous Express/MongoDB backend that used to live in this repo is preserved on the `old-backend` branch.
