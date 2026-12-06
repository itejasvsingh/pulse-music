"use client";

import { ArrowLeft, Download, Music2, Play, Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { formatDuration } from "@/lib/format";
import type { DiscoverCollectionDetail, Track } from "@/lib/types";

interface CollectionViewProps {
  type: "album" | "playlist";
  id: string;
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
  currentTrackId: string | undefined;
  isPlaying: boolean;
  likedIdSet: Set<string>;
  offlineIdSet: Set<string>;
  downloadProgress: Record<string, number>;
  downloadStatus: Record<string, string>;
  downloadErrors: Record<string, boolean>;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onSwipeLike?: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

export function CollectionView({
  type,
  id,
  onBack,
  onPlayAll,
  onDownloadBatch,
  currentTrackId,
  isPlaying,
  likedIdSet,
  offlineIdSet,
  downloadProgress,
  downloadStatus,
  downloadErrors,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onSwipeLike,
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: CollectionViewProps) {
  const [loading, setLoading] = useState(true);
  const [collection, setCollection] = useState<DiscoverCollectionDetail | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const endpoint =
      type === "album"
        ? `/api/home/album?id=${encodeURIComponent(id)}`
        : `/api/home/playlist?id=${encodeURIComponent(id)}`;

    fetch(endpoint)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `Failed to load ${type}`);
        return data as DiscoverCollectionDetail;
      })
      .then((data) => {
        if (!cancelled) setCollection(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : `Could not load ${type}`
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [type, id]);

  const tracks = collection?.tracks ?? [];
  const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition active:scale-95"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Discover
      </button>

      {loading ? (
        <div className="space-y-5">
          <div className="flex items-center gap-4 animate-pulse">
            <div className="h-28 w-28 shrink-0 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
            <div className="flex-1 space-y-2.5">
              <div className="h-5 w-48 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-3.5 w-32 rounded bg-zinc-100 dark:bg-zinc-800/70" />
              <div className="h-8 w-36 rounded-full bg-zinc-100 dark:bg-zinc-800/70" />
            </div>
          </div>
          <TrackListSkeleton count={7} />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : collection ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            <div className="h-32 w-32 shrink-0 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 shadow-md">
              {collection.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={collection.image}
                  alt={collection.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                  <Music2 className="h-10 w-10" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <span className="inline-block rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                {collection.type === "album" ? "Album" : "Chart Playlist"}
              </span>
              <h2 className="text-xl font-bold tracking-tight text-zinc-950 dark:text-white line-clamp-2">
                {collection.title}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">
                {collection.subtitle}
                {collection.year ? ` · ${collection.year}` : ""} ·{" "}
                {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
                {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)}` : ""}
              </p>

              {tracks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onPlayAll(tracks, 0, false)}
                    className="pulse-accent-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Play All
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayAll(tracks, 0, true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition active:scale-95"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Shuffle
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadBatch(tracks)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download All
                  </button>
                </div>
              )}
            </div>
          </div>

          {tracks.length === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-400">
              No playable tracks found in this {type}.
            </p>
          ) : (
            <div className="space-y-1">
              {tracks.map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  isActive={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIdSet.has(track.id)}
                  isDownloaded={offlineIdSet.has(track.id)}
                  downloadProgress={downloadProgress[track.id]}
                  downloadStatus={downloadStatus[track.id]}
                  downloadError={downloadErrors[track.id]}
                  onPlay={() => onPlayAll(tracks, idx, false)}
                  onPlayNext={onPlayNext}
                  onAddToQueue={onAddToQueue}
                  onToggleLike={onToggleLike}
                  enableSwipeLike={true}
                  onSwipeLike={onSwipeLike}
                  onDownload={onDownload}
                  onCancelDownload={onCancelDownload}
                  onAddToPlaylist={onAddToPlaylist}
                />
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
