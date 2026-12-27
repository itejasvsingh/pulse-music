"use client";

import type { ReactNode } from "react";

/** Solid bar at the bottom of the screen that holds the mini player and the tabs. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
      {/* Content fades out behind the bar instead of showing through the gap under it */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-linear-to-t from-background from-45% to-transparent"
      />
      <div className="pointer-events-auto mx-auto max-w-2xl rounded-[2rem] bg-[var(--surface-dock)] shadow-[var(--shadow-player)] ring-1 ring-zinc-200 dark:ring-zinc-800">
        {children}
      </div>
    </div>
  );
}
