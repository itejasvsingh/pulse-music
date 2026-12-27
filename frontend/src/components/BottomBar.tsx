"use client";

import type { ReactNode } from "react";

/** The look shared by the mini player and the tabs. */
export const DOCK_CARD =
  "pointer-events-auto bg-[var(--surface-dock)] shadow-[var(--shadow-player)] ring-1 ring-zinc-200 dark:ring-zinc-800";

/** Bottom of the screen: the mini player, floating just above the tabs. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
      {/* Content fades out behind the bar instead of showing through the gap under it */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-linear-to-t from-background from-45% to-transparent"
      />
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        {children}
      </div>
    </div>
  );
}
