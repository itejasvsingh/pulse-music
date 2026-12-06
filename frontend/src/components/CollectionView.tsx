"use client";

import { ChevronLeft, Download, Music2, Play, Plus, Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PullDownFilterBar } from "@/components/PullDownFilterBar";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { formatDuration } from "@/lib/format";
import { filterAndSortTracks, type LibrarySortKey } from "@/lib/library-sort";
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
  onGoToArtist?: (track: Track) => void;
  onGoToAlbum?: (track: Track) => void;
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
  onGoToArtist,
  onGoToAlbum,
}: CollectionViewProps) {
  const [loading, setLoading] = useState(true);
  const [collection, setCollection] = useState<DiscoverCollectionDetail | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [sortBy, setSortBy] = useState<LibrarySortKey>("dateAdded");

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

  const tracks = useMemo(() => collection?.tracks ?? [], [collection?.tracks]);
  const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  const filteredTracks = useMemo(() => {
    if (!filterQuery.trim() && sortBy === "dateAdded") return tracks;
    return filterAndSortTracks(tracks, filterQuery, sortBy);
  }, [tracks, filterQuery, sortBy]);

  return (
    <div className="space-y-5">
      {loading ? (
        <div className="space-y-5">
          <button
            type="button"
            onClick={onBack}
            className="pulse-liquid-glass inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-800 dark:text-zinc-100"
            aria-label="Back to Discover"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="h-72 w-full rounded-3xl bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
          <TrackListSkeleton count={7} />
        </div>
      ) : error ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={onBack}
            className="pulse-liquid-glass inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-800 dark:text-zinc-100"
            aria-label="Back to Discover"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        </div>
      ) : collection ? (
        <>
          {/* Apple Music Full-Bleed Editorial Hero */}
          <div className="relative -mx-4 -mt-4 overflow-hidden sm:mx-0 sm:mt-0 sm:rounded-3xl">
            <div className="relative h-80 w-full bg-zinc-100 dark:bg-zinc-900">
              {collection.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={collection.image}
                  alt={collection.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                  <Music2 className="h-16 w-16" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-white dark:to-zinc-950" />
            </div>

            {/* Floating Liquid Glass Top Controls */}
            <div className="absolute inset-x-4 top-4 flex items-center justify-between">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Discover"
                className="pulse-liquid-glass flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 dark:text-white transition active:scale-95"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => onDownloadBatch(tracks)}
                aria-label="Download collection"
                className="pulse-liquid-glass inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-zinc-900 dark:text-white transition active:scale-95"
              >
                <Download className="h-4 w-4" />
                Save Offline
              </button>
            </div>

            {/* Centered Editorial Metadata & Pill Actions */}
            <div className="-mt-12 relative z-10 px-5 pb-4 text-center space-y-2">
              <h2 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white line-clamp-2">
                {collection.title}
              </h2>
              <p className="text-base font-medium text-zinc-700 dark:text-zinc-300 line-clamp-1">
                {collection.subtitle}
              </p>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                {collection.type === "album" ? "Album" : "Playlist"}
                {collection.year ? ` · ${collection.year}` : ""} ·{" "}
                {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
                {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)}` : ""}
              </p>

              {tracks.length > 0 && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onPlayAll(tracks, 0, true)}
                    aria-label="Shuffle"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-white transition hover:bg-zinc-300/80 dark:hover:bg-zinc-700 active:scale-95"
                  >
                    <Shuffle className="h-4.5 w-4.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayAll(tracks, 0, false)}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-zinc-950 dark:bg-white px-9 text-sm font-semibold text-white dark:text-zinc-950 shadow-md transition active:scale-95"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Play
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadBatch(tracks)}
                    aria-label="Download all"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-white transition hover:bg-zinc-300/80 dark:hover:bg-zinc-700 active:scale-95"
                  >
                    <Plus className="h-5 w-5" />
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
            <div className="space-y-3">
              <PullDownFilterBar
                open={filterOpen}
                onToggleOpen={setFilterOpen}
                query={filterQuery}
                onQueryChange={setFilterQuery}
                sortBy={sortBy}
                onSortChange={setSortBy}
                placeholder={`Search in ${type}...`}
              />
              {filteredTracks.length === 0 ? (
                <p className="py-10 text-center text-sm text-zinc-400">
                  No tracks match &ldquo;{filterQuery}&rdquo;
                </p>
              ) : (
                <div className="space-y-1">
                  {filteredTracks.map((track, idx) => (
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
                      onPlay={() => onPlayAll(filteredTracks, idx, false)}
                      onPlayNext={onPlayNext}
                      onAddToQueue={onAddToQueue}
                      onToggleLike={onToggleLike}
                      enableSwipeLike={true}
                      onSwipeLike={onSwipeLike}
                      onDownload={onDownload}
                      onCancelDownload={onCancelDownload}
                      onAddToPlaylist={onAddToPlaylist}
                      onGoToArtist={onGoToArtist}
                      onGoToAlbum={onGoToAlbum}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
