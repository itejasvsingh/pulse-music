"use client";

export function TrackListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-1" aria-busy="true" aria-label="Loading tracks">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center gap-3 rounded-2xl p-2 animate-pulse"
        >
          <div className="h-12 w-12 shrink-0 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-3/5 rounded-full bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-3 w-2/5 rounded-full bg-zinc-100 dark:bg-zinc-800/70" />
          </div>
          <div className="h-3 w-9 shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800/70" />
        </div>
      ))}
    </div>
  );
}
