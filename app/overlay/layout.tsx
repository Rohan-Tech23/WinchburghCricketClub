import type { Metadata } from "next";

export const metadata: Metadata = { title: "WCC Overlay" };

/** Forces a fully transparent page so PRISM's Web Page Widget only shows the scoreboard. */
export default function OverlayLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style>{`html, body { background: transparent !important; background-color: transparent !important; overflow: hidden; }`}</style>
      {children}
    </>
  );
}
