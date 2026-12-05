"use client";

import { ArrowUpLeft, Search, X } from "lucide-react";
import dynamic from "next/dynamic";
import { HomeFeed } from "@/components/HomeFeed";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import type { DeezerTrack, Track } from "@/lib/types";

const ArtistView = dynamic(
  () => import("@/components/ArtistView").then((m) => m.ArtistView),
  { ssr: false, loading: () => <TrackListSkeleton count={6} /> }
);

interface DiscoverTabProps {
  query: string;
  onQueryChange: (value: string) => void;
  onClearSearch: () => void;
  onRunSearch: (q: string) => void;
  suggestions: string[];
  showSuggestions: boolean;
  onShowSuggestionsChange: (show: boolean) => void;
  searching: boolean;
  searchError: string | null;
  searchResultsCount: number;
  searchResultsView: Track[];
  selectedArtistId: string | null;
  onSelectArtist: (id: string | null) => void;
  unavailableDeezerIds: Set<string>;
  resolvingDeezerId: string | null;
  onPlayDeezerTrack: (dt: DeezerTrack, list: DeezerTrack[], index: number) => void;
  onPrefetchDeezerTrack: (dt: DeezerTrack) => void;
  onPlayAllDeezer: (tracks: DeezerTrack[], shuffle: boolean) => void;
  recentlyPlayed: Track[];
  onPlayRecent: (tracks: Track[], index: number) => void;
  onClearRecent: () => Promise<void>;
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
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

export function DiscoverTab({
  query,
  onQueryChange,
  onClearSearch,
  onRunSearch,
  suggestions,
  showSuggestions,
  onShowSuggestionsChange,
  searching,
  searchError,
  searchResultsCount,
  searchResultsView,
  selectedArtistId,
  onSelectArtist,
  unavailableDeezerIds,
  resolvingDeezerId,
  onPlayDeezerTrack,
  onPrefetchDeezerTrack,
  onPlayAllDeezer,
  recentlyPlayed,
  onPlayRecent,
  onClearRecent,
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
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: DiscoverTabProps) {
  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRunSearch(query);
        }}
        className="relative z-20"
      >
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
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
          className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 py-3 pl-10 pr-10 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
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
            <div className="absolute left-0 right-0 top-full mt-1.5 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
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
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm text-zinc-800 transition hover:bg-zinc-50 active:bg-zinc-100"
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

      {searching && <TrackListSkeleton count={7} />}

      {!searching && searchError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {searchError}
        </div>
      )}

      {!searching && !searchError && searchResultsCount === 0 && (
        selectedArtistId ? (
          <ArtistView
            key={selectedArtistId}
            artistId={selectedArtistId}
            unavailableIds={unavailableDeezerIds}
            resolvingId={resolvingDeezerId}
            onBack={() => onSelectArtist(null)}
            onSelectArtist={(id) => onSelectArtist(id)}
            onPlayTrack={onPlayDeezerTrack}
            onPrefetchTrack={onPrefetchDeezerTrack}
            onPlayAll={onPlayAllDeezer}
          />
        ) : (
          <HomeFeed
            recentlyPlayed={recentlyPlayed}
            onPlayRecent={onPlayRecent}
            onClearRecent={onClearRecent}
            unavailableIds={unavailableDeezerIds}
            resolvingId={resolvingDeezerId}
            onSelectArtist={(id) => onSelectArtist(id)}
            onPlayTrack={onPlayDeezerTrack}
            onPrefetchTrack={onPrefetchDeezerTrack}
            onPlayAll={onPlayAllDeezer}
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
