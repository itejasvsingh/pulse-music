"use client";

import {
  CloudDownload,
  Download,
  HardDrive,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import { PullDownFilterBar } from "@/components/PullDownFilterBar";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import { usePullDownReveal } from "@/hooks/usePullDownReveal";
import { toTrack, type OfflineMetaRecord } from "@/lib/db";
import { formatBytes } from "@/lib/format";
import { filterAndSortTracks, type LibrarySortKey } from "@/lib/library-sort";
import type { StoragePersistenceStatus } from "@/lib/offline";
import type { Track } from "@/lib/types";

interface DownloadsTabProps {
  offlineRecords: OfflineMetaRecord[];
  totalOfflineBytes: number;
  storageEstimate: { usage: number; quota: number } | null;
  storagePersistence?: StoragePersistenceStatus;
  onRequestPersistence?: () => void;
  missingManifestTracksCount: number;
  restoringDownloads: boolean;
  onRestoreDownloads: () => void;
  onClearAllDownloads: () => void;
  onPlayAll: (tracks: Track[], index: number) => void;
  currentTrackId: string | undefined;
  isPlaying: boolean;
  likedIdSet: Set<string>;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDeleteOffline: (track: Track) => void;
  onGoToArtist?: (track: Track) => void;
  onGoToAlbum?: (track: Track) => void;
}

export function DownloadsTab({
  offlineRecords,
  totalOfflineBytes,
  storageEstimate,
  storagePersistence = "best-effort",
  onRequestPersistence,
  missingManifestTracksCount,
  restoringDownloads,
  onRestoreDownloads,
  onClearAllDownloads,
  onPlayAll,
  currentTrackId,
  isPlaying,
  likedIdSet,
  onToggleLike,
  onDownload,
  onAddToPlaylist,
  onDeleteOffline,
  onGoToArtist,
  onGoToAlbum,
}: DownloadsTabProps) {
  const [filterQuery, setFilterQuery] = useState("");
  const [sortBy, setSortBy] = useState<LibrarySortKey>("dateAdded");
  const { revealed, setRevealed, pullDownHandlers } = usePullDownReveal();

  const filteredRecords = useMemo(
    () => filterAndSortTracks(offlineRecords, filterQuery, sortBy),
    [offlineRecords, filterQuery, sortBy]
  );
  const filteredTracks = useMemo(
    () => filteredRecords.map(toTrack),
    [filteredRecords]
  );

  return (
    <div className="space-y-4" {...pullDownHandlers}>
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200">
              <HardDrive className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Offline Library
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {offlineRecords.length}{" "}
                {offlineRecords.length === 1 ? "track" : "tracks"} ·{" "}
                {formatBytes(totalOfflineBytes)} used
              </p>
            </div>
          </div>
          {offlineRecords.length > 0 && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onClearAllDownloads}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
              >
                Clear all
              </button>
              <button
                type="button"
                onClick={() => onPlayAll(offlineRecords.map(toTrack), 0)}
                className="pulse-accent-btn inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Play All
              </button>
            </div>
          )}
        </div>

        {storageEstimate && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-zinc-800 dark:bg-zinc-200 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(
                      1,
                      Math.round(
                        (storageEstimate.usage / storageEstimate.quota) * 100
                      )
                    )
                  )}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {formatBytes(storageEstimate.usage)} /{" "}
              {formatBytes(storageEstimate.quota)} browser storage used
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-200/70 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-[11px]">
            {storagePersistence === "persistent" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                Persistent storage
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                <ShieldAlert className="h-3 w-3" />
                Best-Effort storage
              </span>
            )}
          </div>
          {storagePersistence !== "persistent" && onRequestPersistence && (
            <button
              type="button"
              onClick={onRequestPersistence}
              className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
            >
              Request persistent
            </button>
          )}
        </div>
        {storagePersistence !== "persistent" && (
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
            iOS Safari can evict browser storage after 7 days of inactivity. Install Pulse to your Home Screen (Share → Add to Home Screen) to protect offline downloads.
          </p>
        )}
      </div>

      {missingManifestTracksCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Cloud downloads available
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {missingManifestTracksCount}{" "}
              {missingManifestTracksCount === 1 ? "track" : "tracks"} not on
              this device yet
            </p>
          </div>
          <button
            type="button"
            disabled={restoringDownloads}
            onClick={onRestoreDownloads}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {restoringDownloads ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudDownload className="h-3.5 w-3.5" />
            )}
            Restore downloads ({missingManifestTracksCount})
          </button>
        </div>
      )}

      {offlineRecords.length === 0 ? (
        <div className="py-16 text-center space-y-2">
          <Download className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-600" />
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
            No offline downloads yet
          </p>
          <p className="text-xs text-zinc-400">
            Tap the download icon on any track to play in Airplane Mode.
          </p>
        </div>
      ) : (
        <>
          <PullDownFilterBar
            open={revealed}
            onToggleOpen={setRevealed}
            query={filterQuery}
            onQueryChange={setFilterQuery}
            sortBy={sortBy}
            onSortChange={setSortBy}
            placeholder="Search downloads..."
          />
          {filteredRecords.length === 0 ? (
            <p className="py-10 text-center text-sm text-zinc-400">
              No downloads match &ldquo;{filterQuery}&rdquo;
            </p>
          ) : (
            <VirtualizedTrackList
              items={filteredRecords}
              getKey={(rec) => rec.id}
              renderItem={(rec, idx) => {
                const track = filteredTracks[idx] ?? toTrack(rec);
                return (
                  <TrackRow
                    track={track}
                    isActive={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIdSet.has(track.id)}
                    isDownloaded={true}
                    onPlay={() => onPlayAll(filteredTracks, idx)}
                    onToggleLike={onToggleLike}
                    onDownload={onDownload}
                    onAddToPlaylist={onAddToPlaylist}
                    onRemove={onDeleteOffline}
                    onGoToArtist={onGoToArtist}
                    onGoToAlbum={onGoToAlbum}
                  />
                );
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
