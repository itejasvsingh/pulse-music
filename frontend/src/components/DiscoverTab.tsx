"use client";

import { ArrowUpLeft, Search, X } from "lucide-react";
import dynamic from "next/dynamic";
import { HomeFeed } from "@/components/HomeFeed";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { SearchProviderFilter } from "@/lib/search-filter";
import type { ListeningStatsSummary, Track } from "@/lib/types";

const ArtistView = dynamic(
  () => import("@/components/ArtistView").then((m) => m.ArtistView),
  { ssr: false, loading: () => <TrackListSkeleton count={6} /> }
);
const CollectionView = dynamic(
  () => import("@/components/CollectionView").then((m) => m.CollectionView),
  { ssr: false, loading: () => <TrackListSkeleton count={6} /> }
);

export type DiscoverViewTarget = {
  type: "artist" | "album" | "playlist";
  id: string;
};

interface DiscoverTabProps {
  query: string;
  onQueryChange: (value: string) => void;
  sourceFilter: SearchProviderFilter;
  onSourceFilterChange: (source: SearchProviderFilter) => void;
  onClearSearch: () => void;
  onRunSearch: (q: string, overrideSource?: SearchProviderFilter) => void;
  listeningStats?: ListeningStatsSummary;
  onOpenCollection?: (view: DiscoverViewTarget) => void;
  suggestions: string[];
  showSuggestions: boolean;
  onShowSuggestionsChange: (show: boolean) => void;
  searching: boolean;
  searchError: string | null;
  searchResultsCount: number;
  searchResultsView: Track[];
  discoverView: DiscoverViewTarget | null;
  onPushDiscoverView: (view: DiscoverViewTarget) => void;
  onPopDiscoverView: () => void;
  recentlyPlayed: Track[];
  onPlayRecent: (tracks: Track[], index: number) => void;
  onClearRecent: () => Promise<void>;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
  currentTrackId: string | undefined;
  isPlaying: boolean;
  likedIdSet: Set<string>;
  offlineIdSet: Set<string>;
  downloadProgress: Record<string, number>;
  downloadStatus: Record<string, string>;
  downloadErrors: Record<string, boolean>;
  onPlayWithRadio: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onSwipeLike?: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

export function DiscoverTab({
  query,
  onQueryChange,
  sourceFilter,
  onSourceFilterChange,
  onClearSearch,
  onRunSearch,
  listeningStats,
  suggestions,
  showSuggestions,
  onShowSuggestionsChange,
  searching,
  searchError,
  searchResultsCount,
  searchResultsView,
  discoverView,
  onPushDiscoverView,
  onPopDiscoverView,
  recentlyPlayed,
  onPlayRecent,
  onClearRecent,
  onPlayAll,
  onDownloadBatch,
  currentTrackId,
  isPlaying,
  likedIdSet,
  offlineIdSet,
  downloadProgress,
  downloadStatus,
  downloadErrors,
  onPlayWithRadio,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onSwipeLike,
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: DiscoverTabProps) {
  const swipeBackHandlers = useSwipeBack(onPopDiscoverView, Boolean(discoverView));

  return (
    <div className="space-y-4" {...swipeBackHandlers}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRunSearch(query);
        }}
        className="relative z-20"
      >
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          id="discover-search"
          name="search"
          type="search"
          value={query}
          onFocus={() => onShowSuggestionsChange(true)}
          onBlur={() => {
            setTimeout(() => onShowSuggestionsChange(false), 150);
          }}
          onChange={(e) => {
            onQueryChange(e.target.value);
            onShowSuggestionsChange(true);
          }}
          placeholder="Search songs, artists, remixes..."
          className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 py-3 pl-10 pr-10 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
        />
        {query && (
          <button
            type="button"
            onClick={onClearSearch}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {showSuggestions &&
          query.trim().length >= 2 &&
          suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl">
              {suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onQueryChange(item);
                    onShowSuggestionsChange(false);
                    onRunSearch(item);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-50 dark:hover:bg-zinc-800 active:bg-zinc-100"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <span className="truncate">{item}</span>
                  </span>
                  <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                </button>
              ))}
            </div>
          )}
      </form>

      <div className="flex items-center gap-2">
        {(
          [
            { key: "all", label: "All" },
            { key: "saavn", label: "Saavn" },
            { key: "youtube", label: "YouTube" },
          ] as const
        ).map((chip) => {
          const active = sourceFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                onSourceFilterChange(chip.key);
                if (query.trim()) {
                  onRunSearch(query, chip.key);
                }
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                active
                  ? "pulse-accent-btn"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {searching && <TrackListSkeleton count={7} />}

      {!searching && searchError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {searchError}
        </div>
      )}

      {!searching && !searchError && searchResultsCount === 0 && (
        discoverView?.type === "artist" ? (
          <ArtistView
            key={`artist-${discoverView.id}`}
            artistId={discoverView.id}
            onBack={onPopDiscoverView}
            onSelectArtist={(id) => onPushDiscoverView({ type: "artist", id })}
            onSelectAlbum={(id) => onPushDiscoverView({ type: "album", id })}
            onPlayAll={onPlayAll}
            onDownloadBatch={onDownloadBatch}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedIdSet={likedIdSet}
            offlineIdSet={offlineIdSet}
            downloadProgress={downloadProgress}
            downloadStatus={downloadStatus}
            downloadErrors={downloadErrors}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onToggleLike={onToggleLike}
            onSwipeLike={onSwipeLike}
            onDownload={onDownload}
            onCancelDownload={onCancelDownload}
            onAddToPlaylist={onAddToPlaylist}
          />
        ) : discoverView ? (
          <CollectionView
            key={`${discoverView.type}-${discoverView.id}`}
            type={discoverView.type}
            id={discoverView.id}
            onBack={onPopDiscoverView}
            onPlayAll={onPlayAll}
            onDownloadBatch={onDownloadBatch}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedIdSet={likedIdSet}
            offlineIdSet={offlineIdSet}
            downloadProgress={downloadProgress}
            downloadStatus={downloadStatus}
            downloadErrors={downloadErrors}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onToggleLike={onToggleLike}
            onSwipeLike={onSwipeLike}
            onDownload={onDownload}
            onCancelDownload={onCancelDownload}
            onAddToPlaylist={onAddToPlaylist}
          />
        ) : (
          <HomeFeed
            recentlyPlayed={recentlyPlayed}
            listeningStats={listeningStats}
            onPlayRecent={onPlayRecent}
            onClearRecent={onClearRecent}
            onSelectArtist={(id) => onPushDiscoverView({ type: "artist", id })}
            onSelectAlbum={(id) => onPushDiscoverView({ type: "album", id })}
            onSelectPlaylist={(id) =>
              onPushDiscoverView({ type: "playlist", id })
            }
            onPlayAll={onPlayAll}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedIdSet={likedIdSet}
            offlineIdSet={offlineIdSet}
            downloadProgress={downloadProgress}
            downloadStatus={downloadStatus}
            downloadErrors={downloadErrors}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
            onToggleLike={onToggleLike}
            onDownload={onDownload}
            onCancelDownload={onCancelDownload}
            onAddToPlaylist={onAddToPlaylist}
          />
        )
      )}

      {!searching && searchResultsView.length > 0 && (
        <VirtualizedTrackList
          items={searchResultsView}
          getKey={(track) => `${track.source}-${track.id}`}
          renderItem={(track) => (
            <TrackRow
              track={track}
              isActive={currentTrackId === track.id}
              isPlaying={isPlaying}
              isLiked={likedIdSet.has(track.id)}
              isDownloaded={offlineIdSet.has(track.id)}
              downloadProgress={downloadProgress[track.id]}
              downloadStatus={downloadStatus[track.id]}
              downloadError={downloadErrors[track.id]}
              onPlay={onPlayWithRadio}
              onPlayNext={onPlayNext}
              onAddToQueue={onAddToQueue}
              onToggleLike={onToggleLike}
              enableSwipeLike={true}
              onSwipeLike={onSwipeLike}
              onDownload={onDownload}
              onCancelDownload={onCancelDownload}
              onAddToPlaylist={onAddToPlaylist}
            />
          )}
        />
      )}
    </div>
  );
}
