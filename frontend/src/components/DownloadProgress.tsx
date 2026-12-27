"use client";

import { X } from "lucide-react";
import { Cover } from "@/components/Cover";
import { ICON_BUTTON } from "@/components/ScreenHeader";
import { useSongActions } from "@/components/SongRow";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import type { UpgradeProgress } from "@/hooks/useDownloadUpgrades";
import { songTitle } from "@/lib/format";
import type { Track } from "@/lib/types";

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className="block h-1 overflow-hidden rounded-full bg-zinc-300 dark:bg-zinc-700"
    >
      <span
        className="block h-full rounded-full bg-emerald-600 transition-[width] duration-200 dark:bg-emerald-400"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </span>
  );
}

interface DownloadProgressProps {
  /** Songs being downloaded or waiting for their turn. */
  songs: Track[];
  bulk: BulkDownloadProgress | null;
  onCancelBulk: () => void;
}

/** Old downloads being replaced by 320 kbps ones. */
export function UpgradeProgressCard({ upgrade, onStop }: { upgrade: UpgradeProgress; onStop: () => void }) {
  const { song, percent, done, total } = upgrade;
  return (
    <section aria-label="Upgrading" className="mt-4 rounded-[1.5rem] bg-zinc-200/70 px-4 pb-4 pt-3 dark:bg-zinc-900">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">
          Upgrading to 320 kbps · {done + 1} of {total}
        </h2>
        <button type="button" onClick={onStop} className="-mr-2 h-11 px-2 text-[0.94rem] font-medium text-zinc-600 dark:text-zinc-300">
          Stop
        </button>
      </div>
      <ProgressBar percent={((done + percent / 100) / total) * 100} label="Upgrading downloads" />
      <p className="mt-2 flex justify-between gap-3 text-sm text-zinc-600 dark:text-zinc-300">
        <span className="truncate">{songTitle(song.title)}</span>
        <span className="shrink-0 tabular-nums">{percent}%</span>
      </p>
    </section>
  );
}

/** What is being downloaded right now, at the top of Downloads. */
export function DownloadProgress({ songs, bulk, onCancelBulk }: DownloadProgressProps) {
  const { downloadProgress, onCancelDownload } = useSongActions();
  if (songs.length === 0 && !bulk) return null;
  const done = bulk ? bulk.completed + bulk.failed : 0;
  return (
    <section aria-label="Downloading" className="mt-4 rounded-[1.5rem] bg-zinc-200/70 px-4 py-3 dark:bg-zinc-900">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">
          {bulk ? `Downloading ${done} of ${bulk.total} songs` : songs.length === 1 ? "Downloading 1 song" : `Downloading ${songs.length} songs`}
        </h2>
        {bulk && (
          <button type="button" onClick={onCancelBulk} className="-mr-2 h-11 px-2 text-[0.94rem] font-medium text-zinc-600 dark:text-zinc-300">
            Stop
          </button>
        )}
      </div>
      {bulk && <ProgressBar percent={(done / Math.max(1, bulk.total)) * 100} label="All songs" />}
      <ul className={bulk ? "mt-2" : ""}>
        {songs.map((song) => {
          const percent = downloadProgress[song.id] ?? 0;
          return (
            <li key={song.id} className="flex items-center gap-3 py-1.5">
              <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                <Cover src={song.image} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-base font-medium tracking-tight">{songTitle(song.title)}</span>
                  <span className="shrink-0 text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
                    {percent > 1 ? `${Math.round(percent)}%` : "Waiting"}
                  </span>
                </span>
                <span className="mt-1.5 block">
                  <ProgressBar percent={percent} label={song.title} />
                </span>
              </span>
              <button type="button" onClick={() => onCancelDownload(song)} aria-label={`Cancel ${song.title}`} className={`${ICON_BUTTON} -mr-3`}>
                <X className="h-5 w-5" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
