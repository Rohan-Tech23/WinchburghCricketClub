import Link from "next/link";

export default function Home() {
  return (
    <main className="min-h-dvh bg-slate-950 text-white flex items-center justify-center p-6">
      <div className="max-w-sm w-full space-y-4 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/wcc-logo.webp" alt="Winchburgh Cricket Club" className="mx-auto h-40 w-40 rounded-full bg-white" />
        <h1 className="text-2xl font-black tracking-tight">
          <span className="text-amber-400">WINCHBURGH CC</span> Scoreboard
        </h1>
        <p className="text-slate-400 text-sm">Live stream overlay for PRISM Live Studio.</p>
        <div className="grid gap-3">
          <Link href="/admin" className="rounded-xl bg-amber-400 text-slate-950 font-bold py-4">
            Open Admin Panel
          </Link>
          <Link href="/overlay" className="rounded-xl bg-slate-800 font-bold py-4">
            View Overlay
          </Link>
        </div>
      </div>
    </main>
  );
}
