"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Scoreboard from "@/components/Scoreboard";
import { useScore } from "@/components/useScore";
import { extractMatchId } from "@/lib/match-id";
import type { AppState, MatchPatch, Mode, ScoringAction } from "@/lib/types";

const PIN_KEY = "wcc-admin-pin";

type Diagnosis = { ok: boolean; endpoint: string; httpStatus: number | null; message: string; rawSnippet: string };
type AdminResponse = {
  ok: boolean;
  state?: AppState;
  storage?: "redis" | "memory";
  error?: string;
  info?: string;
  diagnosis?: Diagnosis;
};

const store = {
  get: () => {
    try {
      return localStorage.getItem(PIN_KEY) ?? "";
    } catch {
      return "";
    }
  },
  set: (v: string) => {
    try {
      if (v) localStorage.setItem(PIN_KEY, v);
      else localStorage.removeItem(PIN_KEY);
    } catch {}
  },
};

async function postAdmin(pin: string, body: unknown): Promise<{ status: number; data: AdminResponse }> {
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-pin": pin },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({ ok: false, error: "Bad response" }))) as AdminResponse;
  return { status: res.status, data };
}

export default function AdminPage() {
  const [pin, setPin] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  // Try a remembered PIN on load.
  useEffect(() => {
    const saved = store.get();
    if (!saved) {
      setChecking(false);
      return;
    }
    postAdmin(saved, { action: "login" })
      .then(({ data }) => (data.ok ? setPin(saved) : store.set("")))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <Shell><p className="text-center text-slate-400 py-20">Loading…</p></Shell>;
  if (!pin)
    return (
      <Login
        onSuccess={(p) => {
          store.set(p);
          setPin(p);
        }}
      />
    );
  return (
    <Dashboard
      pin={pin}
      onLogout={() => {
        store.set("");
        setPin(null);
      }}
    />
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-xl px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">{children}</div>
    </div>
  );
}

/* ------------------------------ Login ------------------------------ */

function Login({ onSuccess }: { onSuccess: (pin: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await postAdmin(value, { action: "login" });
      if (data.ok) onSuccess(value);
      else setError(data.error || "Wrong PIN");
    } catch {
      setError("Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={submit} className="mt-16 space-y-5 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/wcc-logo.webp" alt="Winchburgh Cricket Club" className="mx-auto h-32 w-32 rounded-full bg-white" />
        <h1 className="text-2xl font-black">
          <span className="text-amber-400">WINCHBURGH CC</span>
          <br />
          Scoreboard Admin
        </h1>
        <input
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          placeholder="PIN"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-xl bg-slate-900 border border-slate-700 px-4 py-4 text-center text-3xl tracking-[0.5em] outline-none focus:border-amber-400"
          autoFocus
        />
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <button disabled={busy || !value} className="w-full rounded-xl bg-amber-400 py-4 font-bold text-slate-950 disabled:opacity-50">
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </Shell>
  );
}

/* ---------------------------- Dashboard ---------------------------- */

const MODES: { id: Mode; label: string }[] = [
  { id: "playhq", label: "PlayHQ Auto" },
  { id: "manual", label: "Manual" },
  { id: "demo", label: "Demo" },
];

function Dashboard({ pin, onLogout }: { pin: string; onLogout: () => void }) {
  const [state, setState] = useState<AppState | null>(null);
  const [storage, setStorage] = useState<"redis" | "memory" | null>(null);
  const [toast, setToast] = useState("");
  const { score, refresh } = useScore("", 3000);
  const queue = useRef<Promise<AdminResponse | undefined>>(Promise.resolve(undefined));
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2200);
  }, []);

  /** Sends admin actions strictly in order, so rapid taps are never lost or reordered. */
  const send = useCallback(
    (body: unknown): Promise<AdminResponse | undefined> => {
      const run = async (): Promise<AdminResponse | undefined> => {
        try {
          const { status, data } = await postAdmin(pin, body);
          if (status === 401) {
            onLogout();
            return;
          }
          if (!data.ok) {
            flash(data.error || "Something went wrong");
            return;
          }
          if (data.state) setState(data.state);
          if (data.storage) setStorage(data.storage);
          if (data.info) flash(data.info);
          refresh();
          return data;
        } catch {
          flash("Network error — try again");
        }
      };
      const next = queue.current.then(run);
      queue.current = next;
      return next;
    },
    [pin, onLogout, flash, refresh],
  );

  useEffect(() => {
    send({ action: "getState" });
  }, [send]);

  const score_ = (op: ScoringAction) => send({ action: "score", op });

  return (
    <Shell>
      <header className="flex items-center justify-between gap-3 py-2">
        <h1 className="flex items-center gap-2 text-lg font-black leading-tight">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/wcc-logo.webp" alt="" className="h-10 w-10 rounded-full bg-white" />
          Scoreboard
        </h1>
        <div className="flex gap-2">
          <CopyOverlayButton onCopied={() => flash("Overlay URL copied")} />
          <button onClick={onLogout} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-300">
            Lock
          </button>
        </div>
      </header>

      {storage === "memory" && (
        <p className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Using in-memory storage. Fine locally — on Vercel connect Upstash Redis so the overlay sees your changes.
        </p>
      )}

      {/* Mode switcher */}
      <div className="sticky top-0 z-10 -mx-4 mb-4 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900 p-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => state?.mode !== m.id && send({ action: "setMode", mode: m.id })}
              className={`rounded-lg py-3 text-sm font-bold transition ${
                state?.mode === m.id ? "bg-amber-400 text-slate-950" : "text-slate-300"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live preview (exactly what the overlay shows) */}
      <section className="mb-5">
        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-[radial-gradient(ellipse_at_top,#2f6b3a,#123018)]">
          <Scoreboard score={score} />
        </div>
        <p className="mt-1 text-right text-[11px] text-slate-500">
          Live preview{score?.stale ? " · ⚠ stale (PlayHQ unavailable — showing last score)" : ""}
        </p>
      </section>

      {!state ? (
        <p className="text-center text-slate-400">Loading…</p>
      ) : state.mode === "playhq" ? (
        <PlayHQPanel state={state} send={send} />
      ) : state.mode === "manual" ? (
        <ManualPanel state={state} score={score_} send={send} />
      ) : (
        <DemoPanel send={send} />
      )}

      <div
        className={`pointer-events-none fixed inset-x-0 bottom-6 flex justify-center transition-opacity ${toast ? "opacity-100" : "opacity-0"}`}
      >
        <span className="rounded-full bg-slate-800 px-4 py-2 text-sm shadow-lg">{toast}</span>
      </div>
    </Shell>
  );
}

function CopyOverlayButton({ onCopied }: { onCopied: () => void }) {
  const copy = async () => {
    // Strip mode: the bar fills PRISM's web widget box — resize the box into a wide strip.
    const url = `${window.location.origin}/overlay?fit=1`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    onCopied();
  };
  return (
    <button onClick={copy} className="whitespace-nowrap rounded-lg bg-amber-400 px-3 py-2 text-sm font-bold text-slate-950">
      Copy Overlay URL
    </button>
  );
}

/* ----------------------------- PlayHQ ----------------------------- */

function PlayHQPanel({ state, send }: { state: AppState; send: (b: unknown) => Promise<AdminResponse | undefined> }) {
  const [url, setUrl] = useState(state.matchUrl);
  const [testing, setTesting] = useState(false);
  const [diag, setDiag] = useState<Diagnosis | null>(null);
  const extracted = extractMatchId(url);
  const test = async () => {
    setTesting(true);
    setDiag(null);
    const res = await send({ action: "testPlayhq" });
    setDiag(res?.diagnosis ?? null);
    setTesting(false);
  };

  return (
    <section className="space-y-3">
      <Card title="PlayHQ match">
        <label className="block text-xs text-slate-400 mb-1">Paste the PlayHQ game centre URL</label>
        <textarea
          rows={3}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.playhq.com/…/game-centre/…"
          className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm outline-none focus:border-amber-400"
        />
        <p className="mt-1 text-xs text-slate-400">
          Match ID: <code className="text-amber-300">{extracted || "—"}</code>
        </p>
        <button
          disabled={!extracted}
          onClick={() => send({ action: "setMatch", matchUrl: url })}
          className="mt-3 w-full rounded-xl bg-amber-400 py-3 font-bold text-slate-950 disabled:opacity-40"
        >
          Save match
        </button>
        <p className="mt-3 text-xs text-slate-500">
          Saved ID: <code>{state.matchId || "none"}</code>. The overlay polls PlayHQ every 5s. If PlayHQ is down
          the last score stays up.
        </p>
        <button
          disabled={!state.matchId || testing}
          onClick={test}
          className="mt-3 w-full rounded-xl bg-slate-800 py-3 font-bold disabled:opacity-40"
        >
          {testing ? "Testing…" : "Test PlayHQ connection"}
        </button>
        {diag && (
          <div className={`mt-3 rounded-lg px-3 py-2 text-sm ${diag.ok ? "bg-emerald-900/40 text-emerald-200" : "bg-red-900/40 text-red-200"}`}>
            <p className="font-bold">{diag.ok ? "✓ " : "✕ "}{diag.message}</p>
            <p className="mt-1 text-xs opacity-70">
              {diag.endpoint} · HTTP {diag.httpStatus ?? "—"}
            </p>
            {diag.rawSnippet && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs opacity-80">Raw response (for updating lib/playhq.ts)</summary>
                <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all text-[10px] opacity-80">{diag.rawSnippet}</pre>
              </details>
            )}
          </div>
        )}
      </Card>
    </section>
  );
}

/* ------------------------------ Demo ------------------------------ */

function DemoPanel({ send }: { send: (b: unknown) => Promise<AdminResponse | undefined> }) {
  return (
    <Card title="Demo mode">
      <p className="text-sm text-slate-300">
        A simulated Winchburgh CC run chase — a new ball every 4 seconds. Open the overlay URL in PRISM to test the
        widget layout before match day.
      </p>
      <button onClick={() => send({ action: "restartDemo" })} className="mt-3 w-full rounded-xl bg-slate-800 py-3 font-bold">
        Restart demo from 0/0
      </button>
    </Card>
  );
}

/* ----------------------------- Manual ----------------------------- */

type Pending = null | "wide" | "noball";

function ManualPanel({
  state,
  score,
  send,
}: {
  state: AppState;
  score: (op: ScoringAction) => Promise<unknown>;
  send: (b: unknown) => Promise<AdminResponse | undefined>;
}) {
  const m = state.match;
  const [pending, setPending] = useState<Pending>(null);
  const edit = (patch: MatchPatch) => score({ type: "edit", patch });
  const fig = m.bowlerName ? m.bowlers[m.bowlerName] : undefined;
  const ballInOver = m.legalBalls % 6;
  const overDone = m.legalBalls > 0 && ballInOver === 0 && !!m.bowlerName;

  const tapRuns = (r: number) => {
    if (pending === "wide") score({ type: "wide", extra: r });
    else if (pending === "noball") score({ type: "noball", batRuns: r });
    else score({ type: "runs", runs: r });
    setPending(null);
  };

  return (
    <section className="space-y-4">
      {/* Scoring pad */}
      <Card title={`${m.battingTeam} ${m.runs}/${m.wickets} · ${Math.floor(m.legalBalls / 6)}.${ballInOver} ov`}>
        {pending ? (
          <div className="mb-3 flex items-center justify-between rounded-lg bg-violet-600/20 px-3 py-2 text-sm text-violet-200">
            <span>{pending === "wide" ? "Wide: tap extra runs taken (0 = just the wide)" : "No ball: tap runs off the bat"}</span>
            <button onClick={() => setPending(null)} className="font-bold underline">
              Cancel
            </button>
          </div>
        ) : overDone ? (
          <div className="mb-3 rounded-lg bg-amber-500/15 px-3 py-2 text-sm text-amber-200">Over complete. Tap End Over.</div>
        ) : null}

        <div className="grid grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((r) => (
            <Pad key={r} onClick={() => tapRuns(r)} tone={pending ? "violet" : r === 0 ? "slate" : "plain"}>
              {pending ? `+${r}` : r}
            </Pad>
          ))}
          <Pad onClick={() => tapRuns(4)} tone={pending ? "violet" : "blue"}>
            {pending ? "+4" : "4"}
          </Pad>
          <Pad onClick={() => tapRuns(6)} tone={pending ? "violet" : "gold"}>
            {pending ? "+6" : "6"}
          </Pad>
          <Pad onClick={() => { setPending(null); score({ type: "wicket" }); }} tone="red" span={2}>
            Wicket
          </Pad>
          <Pad onClick={() => setPending(pending === "wide" ? null : "wide")} tone={pending === "wide" ? "violetOn" : "violet"} span={2} small>
            Wide
          </Pad>
          <Pad onClick={() => setPending(pending === "noball" ? null : "noball")} tone={pending === "noball" ? "violetOn" : "violet"} span={2} small>
            No Ball
          </Pad>
          <Pad onClick={() => score({ type: "swapStrike" })} tone="slate" small>
            Swap Strike
          </Pad>
          <Pad onClick={() => score({ type: "endOver" })} tone={overDone ? "goldOutline" : "slate"} small>
            End Over
          </Pad>
          <Pad onClick={() => { setPending(null); send({ action: "undo" }); }} tone="slate" span={2} small>
            ↶ Undo ({state.undo.length})
          </Pad>
        </div>
      </Card>

      {/* Players */}
      <Card title="At the crease">
        {[0, 1].map((i) => {
          const b = m.batters[i];
          const onStrike = m.striker === i;
          return (
            <div key={i} className="mb-2 flex items-center gap-2">
              <button
                onClick={() => !onStrike && edit({ striker: i as 0 | 1 })}
                className={`h-11 w-11 shrink-0 rounded-lg text-xl font-black ${onStrike ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-500"}`}
                aria-label="Set on strike"
              >
                *
              </button>
              <TextField
                value={b.name}
                placeholder={`Batter ${i + 1}`}
                onCommit={(v) => edit(i === 0 ? { batter0: v } : { batter1: v })}
              />
              <span className="w-16 shrink-0 text-right font-bold tabular-nums">
                {b.runs} <span className="text-xs text-slate-400">({b.balls})</span>
              </span>
            </div>
          );
        })}
        <div className="mt-3 flex items-center gap-2">
          <span className="w-11 shrink-0 text-center text-xs text-slate-400">Bowl</span>
          <TextField
            value={m.bowlerName}
            placeholder={m.bowlerName ? "" : "Pick next bowler"}
            list="wcc-bowlers"
            onCommit={(v) => edit({ bowlerName: v })}
          />
          <span className="w-16 shrink-0 text-right text-sm font-bold tabular-nums">
            {fig ? `${Math.floor(fig.legalBalls / 6)}.${fig.legalBalls % 6}-${fig.runs}-${fig.wickets}` : "—"}
          </span>
        </div>
        <datalist id="wcc-bowlers">
          {Object.keys(m.bowlers).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {Object.keys(m.bowlers).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {Object.entries(m.bowlers).map(([n, f]) => (
              <button
                key={n}
                onClick={() => edit({ bowlerName: n })}
                className={`rounded-full px-3 py-1 text-xs ${n === m.bowlerName ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-300"}`}
              >
                {n} {Math.floor(f.legalBalls / 6)}.{f.legalBalls % 6}-{f.runs}-{f.wickets}
              </button>
            ))}
          </div>
        )}
      </Card>

      {/* Match setup */}
      <Card title="Match setup">
        <div className="grid grid-cols-2 gap-2">
          <Labeled label="Batting team">
            <TextField value={m.battingTeam} onCommit={(v) => edit({ battingTeam: v })} />
          </Labeled>
          <Labeled label="Bowling team">
            <TextField value={m.bowlingTeam} onCommit={(v) => edit({ bowlingTeam: v })} />
          </Labeled>
          <Labeled label="Innings">
            <div className="grid grid-cols-2 gap-1">
              {[1, 2].map((n) => (
                <button
                  key={n}
                  onClick={() => edit({ innings: n as 1 | 2 })}
                  className={`rounded-lg py-2 font-bold ${m.innings === n ? "bg-amber-400 text-slate-950" : "bg-slate-800"}`}
                >
                  {n === 1 ? "1st" : "2nd"}
                </button>
              ))}
            </div>
          </Labeled>
          <Labeled label="Overs per side">
            <TextField value={String(m.totalOvers)} inputMode="numeric" onCommit={(v) => edit({ totalOvers: Number(v) })} />
          </Labeled>
          <Labeled label="Target (2nd inns)">
            <TextField
              value={m.target ? String(m.target) : ""}
              placeholder="none"
              inputMode="numeric"
              onCommit={(v) => edit({ target: v ? Number(v) : null })}
            />
          </Labeled>
          <Labeled label="Swap sides">
            <button onClick={() => score({ type: "swapTeams" })} className="w-full rounded-lg bg-slate-800 py-2 font-bold">
              ⇄ Teams
            </button>
          </Labeled>
        </div>
        <Labeled label="Status text (1st innings, e.g. toss)">
          <TextField
            value={m.statusNote}
            placeholder="Winchburgh CC won the toss and elected to bat"
            onCommit={(v) => edit({ statusNote: v })}
          />
        </Labeled>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() => confirm(`Start 2nd innings? ${m.bowlingTeam} will need ${m.runs + 1}.`) && score({ type: "startSecondInnings" })}
            className="rounded-xl bg-emerald-700 py-3 font-bold"
          >
            Start 2nd innings
          </button>
          <button
            onClick={() => confirm("Reset the score to 0/0? (Undo still works)") && score({ type: "reset" })}
            className="rounded-xl bg-red-900/70 py-3 font-bold"
          >
            Reset score
          </button>
        </div>
      </Card>
    </section>
  );
}

/* --------------------------- UI helpers --------------------------- */

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">{title}</h2>
      {children}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mt-2 block">
      <span className="mb-1 block text-[11px] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

/** Text input that commits on blur / Enter; resyncs when the server value changes. */
function TextField({
  value,
  onCommit,
  placeholder,
  inputMode,
  list,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  inputMode?: "numeric" | "text";
  list?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = draft.trim();
    if (v !== value) onCommit(v);
  };
  return (
    <input
      value={draft}
      placeholder={placeholder}
      inputMode={inputMode}
      list={list}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className="h-11 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 outline-none focus:border-amber-400"
    />
  );
}

const TONES = {
  plain: "bg-slate-100 text-slate-950",
  slate: "bg-slate-800 text-slate-100",
  blue: "bg-blue-600 text-white",
  gold: "bg-gradient-to-br from-amber-400 to-green-500 text-slate-950",
  red: "bg-red-600 text-white",
  violet: "bg-violet-700/80 text-white",
  violetOn: "bg-violet-400 text-slate-950 ring-2 ring-violet-200",
  goldOutline: "bg-slate-800 text-amber-300 ring-2 ring-amber-400",
} as const;

function Pad({
  children,
  onClick,
  tone = "plain",
  span = 1,
  small,
}: {
  children: React.ReactNode;
  onClick: () => void;
  tone?: keyof typeof TONES;
  span?: 1 | 2;
  small?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`${TONES[tone]} ${span === 2 ? "col-span-2" : ""} ${small ? "text-base" : "text-2xl"} h-16 select-none rounded-xl font-black shadow active:scale-95 transition-transform touch-manipulation`}
    >
      {children}
    </button>
  );
}
