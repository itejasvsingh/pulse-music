"use client";

import { ArrowDownToLine, ChevronLeft, MoreVertical, Play, Shuffle } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { CoverMosaic } from "@/components/Cover";
import { PullDownFilterBar } from "@/components/PullDownFilterBar";
import { ICON_BUTTON } from "@/components/ScreenHeader";
import { TrackListSkeleton } from "@/components/Skeletons";
import { SongRow } from "@/components/SongRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import { usePullDownReveal } from "@/hooks/usePullDownReveal";
import { largeArtwork } from "@/lib/artwork-url";
import { filterAndSortTracks, type LibrarySortKey } from "@/lib/library-sort";
import type { Track } from "@/lib/types";

interface SongListPageProps {
  title: string;
  subtitle?: string;
  /** Used when it isn't clear from the songs, such as an album's own cover. */
  image?: string;
  tracks: Track[];
  onBack: () => void;
  onPlay: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadAll?: (tracks: Track[]) => void;
  /** Items for the menu at the top right. Call `close` when one is chosen. */
  menu?: (close: () => void) => ReactNode;
  numbered?: boolean;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyText?: string;
  onRemove?: (track: Track) => void;
  removeLabel?: string;
  /** Only offered while the list is in its own order. */
  onMove?: (index: number, delta: -1 | 1) => void;
  children?: ReactNode;
}

function totalTime(tracks: Track[]): string {
  const minutes = Math.round(tracks.reduce((sum, t) => sum + (t.duration || 0), 0) / 60);
  if (minutes < 1) return "";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

/** One page for every list of songs: playlists, albums, likes, downloads, mixes and charts. */
export function SongListPage({
  title,
  subtitle,
  image,
  tracks,
  onBack,
  onPlay,
  onDownloadAll,
  menu,
  numbered = false,
  loading = false,
  error,
  onRetry,
  emptyTitle = "Nothing here yet",
  emptyText = "",
  onRemove,
  removeLabel,
  onMove,
  children,
}: SongListPageProps) {
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<LibrarySortKey>("dateAdded");
  const [menuOpen, setMenuOpen] = useState(false);
  const { revealed, setRevealed, pullDownHandlers } = usePullDownReveal();
  const ownOrder = !query.trim() && sortBy === "dateAdded";
  const shown = useMemo(
    () => (ownOrder ? tracks : filterAndSortTracks(tracks, query, sortBy)),
    [ownOrder, tracks, query, sortBy]
  );
  const images = useMemo(
    () => (image ? [largeArtwork(image)] : tracks.slice(0, 40).map((t) => t.image)),
    [image, tracks]
  );
  const details = [
    subtitle,
    tracks.length > 0 && `${tracks.length} ${tracks.length === 1 ? "song" : "songs"}`,
    totalTime(tracks),
  ].filter(Boolean);

  return (
    <div {...pullDownHandlers}>
      <div className="-mx-2 flex items-center justify-between">
        <button type="button" onClick={onBack} aria-label="Back" className={ICON_BUTTON}>
          <ChevronLeft className="h-7 w-7" />
        </button>
        {menu && !loading && !error && (
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={`Options for ${title}`}
            aria-haspopup="dialog"
            className={ICON_BUTTON}
          >
            <MoreVertical className="h-6 w-6" />
          </button>
        )}
      </div>

      {error ? (
        <div className="space-y-4 py-20 text-center">
          <p className="text-lg font-semibold tracking-tight">{error}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="pulse-accent-btn h-12 rounded-2xl px-6 font-semibold">
              Try again
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="mt-1 flex items-end gap-4">
            <div className="h-36 w-36 shrink-0 overflow-hidden rounded-[1.4rem] sm:h-44 sm:w-44">
              {loading ? <div className="h-full animate-pulse bg-zinc-200 dark:bg-zinc-800" /> : <CoverMosaic images={images} />}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="line-clamp-3 text-balance break-words text-[1.85rem] font-bold leading-[1.02] tracking-[-0.045em]">
                {title}
              </h1>
              <p className="mt-2 line-clamp-2 text-sm text-zinc-500 dark:text-zinc-400">{details.join(" · ")}</p>
            </div>
          </div>

          {tracks.length > 0 && (
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onPlay(shown, 0, false)}
                className="pulse-accent-btn flex h-[3.25rem] flex-1 items-center justify-center gap-2 rounded-[1.65rem] text-base font-semibold transition active:scale-[0.98]"
              >
                <Play className="h-5 w-5 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => onPlay(shown, 0, true)}
                className="flex h-[3.25rem] flex-1 items-center justify-center gap-2 rounded-[1.65rem] bg-zinc-200/70 text-base font-semibold transition active:scale-[0.98] dark:bg-zinc-800"
              >
                <Shuffle className="h-5 w-5" />
                Shuffle
              </button>
              {onDownloadAll && (
                <button
                  type="button"
                  onClick={() => onDownloadAll(tracks)}
                  aria-label="Download all"
                  className="flex h-[3.25rem] w-[3.25rem] shrink-0 items-center justify-center rounded-full bg-zinc-200/70 transition active:scale-95 dark:bg-zinc-800"
                >
                  <ArrowDownToLine className="h-5 w-5" />
                </button>
              )}
            </div>
          )}

          {children}

          <div className="mt-4 space-y-2">
            {loading ? (
              <TrackListSkeleton count={7} />
            ) : tracks.length === 0 ? (
              <div className="space-y-1 py-16 text-center">
                <p className="text-lg font-semibold tracking-tight">{emptyTitle}</p>
                <p className="text-base text-zinc-500 dark:text-zinc-400">{emptyText}</p>
              </div>
            ) : (
              <>
                <PullDownFilterBar
                  open={revealed}
                  onToggleOpen={setRevealed}
                  query={query}
                  onQueryChange={setQuery}
                  sortBy={sortBy}
                  onSortChange={setSortBy}
                  placeholder={`Search in ${title}`}
                />
                {shown.length === 0 ? (
                  <p className="py-10 text-center text-base text-zinc-500 dark:text-zinc-400">
                    No songs match &ldquo;{query}&rdquo;
                  </p>
                ) : (
                  <div className="-mx-2">
                    <VirtualizedTrackList
                      items={shown}
                      getKey={(track, index) => `${track.id}-${ownOrder ? index : ""}`}
                      renderItem={(track, index) => (
                        <SongRow
                          track={track}
                          rank={numbered && ownOrder ? index + 1 : undefined}
                          onPlay={() => onPlay(shown, index, false)}
                          onRemove={onRemove}
                          removeLabel={removeLabel}
                          onMoveUp={onMove && ownOrder && index > 0 ? () => onMove(index, -1) : undefined}
                          onMoveDown={
                            onMove && ownOrder && index < tracks.length - 1 ? () => onMove(index, 1) : undefined
                          }
                        />
                      )}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {menu && (
        <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} label={`Options for ${title}`}>
          <p className="truncate px-4 pb-2 text-lg font-semibold tracking-tight">{title}</p>
          {menu(() => setMenuOpen(false))}
        </BottomSheet>
      )}
    </div>
  );
}
