"use client";

import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Folder,
  FolderPlus,
  Link2,
  ListMusic,
  Loader2,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Radio,
  Shuffle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PullDownFilterBar } from "@/components/PullDownFilterBar";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import { usePullDownReveal } from "@/hooks/usePullDownReveal";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { PlaylistTrackRecord } from "@/lib/db";
import { formatDuration } from "@/lib/format";
import { filterAndSortTracks, type LibrarySortKey } from "@/lib/library-sort";
import type { LibraryPin, PlaylistFolder, Track } from "@/lib/types";

interface PlaylistItem {
  id?: string | number;
  name: string;
  createdAt?: number;
  folderId?: string;
  excludeFromTaste?: boolean;
}

interface PlaylistsTabProps {
  selectedPlaylist: PlaylistItem | null;
  selectedPlaylistId: string | number | null;
  onSelectPlaylistId: (id: string | number | null) => void;
  selectedPlaylistTracks: Track[];
  activePlaylists: PlaylistItem[];
  allPlaylistTracks: PlaylistTrackRecord[];
  isSignedIn: boolean;
  newPlaylistName: string;
  onNewPlaylistNameChange: (name: string) => void;
  editingPlaylistName: string | null;
  onEditingPlaylistNameChange: (name: string | null) => void;
  onCreatePlaylist: (name: string) => Promise<void>;
  onRenamePlaylist: (name: string) => Promise<void>;
  onDeletePlaylist: (id: string | number) => void;
  onOpenImportPlaylist: () => void;
  onMovePlaylistTrack: (index: number, delta: -1 | 1) => void;
  onRemoveTrackFromPlaylist: (track: Track) => Promise<void>;
  onDownloadBatch: (tracks: Track[]) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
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
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  cloudSyncStatus?: "idle" | "syncing" | "synced" | "failed";
  onRetryCloudSync?: () => void;
  playlistMetaById?: Record<string, { count: number; coverImage?: string }>;
  pins?: LibraryPin[];
  folders?: PlaylistFolder[];
  onTogglePin?: (pin: Omit<LibraryPin, "pinnedAt">) => void;
  onOpenPin?: (pin: LibraryPin) => void;
  onCreateFolder?: (name: string) => void;
  onDeleteFolder?: (folderId: string) => void;
  onAssignPlaylistFolder?: (
    playlistId: string | number,
    folderId: string
  ) => void;
  onToggleExcludeFromTaste?: (
    playlistId: string | number,
    exclude: boolean
  ) => void;
  onSmartReorderPlaylist?: () => void;
  onOpenLiveJam?: () => void;
  onOpenAiPlaylist?: () => void;
  onGoToArtist?: (track: Track) => void;
  onGoToAlbum?: (track: Track) => void;
}

export function PlaylistsTab({
  selectedPlaylist,
  selectedPlaylistId,
  onSelectPlaylistId,
  selectedPlaylistTracks,
  activePlaylists,
  allPlaylistTracks,
  isSignedIn,
  newPlaylistName,
  onNewPlaylistNameChange,
  editingPlaylistName,
  onEditingPlaylistNameChange,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onOpenImportPlaylist,
  onMovePlaylistTrack,
  onRemoveTrackFromPlaylist,
  onDownloadBatch,
  onPlayAll,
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
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
  cloudSyncStatus = "idle",
  onRetryCloudSync,
  playlistMetaById = {},
  pins = [],
  folders = [],
  onTogglePin,
  onOpenPin,
  onCreateFolder,
  onDeleteFolder,
  onAssignPlaylistFolder,
  onToggleExcludeFromTaste,
  onSmartReorderPlaylist,
  onOpenLiveJam,
  onOpenAiPlaylist,
  onGoToArtist,
  onGoToAlbum,
}: PlaylistsTabProps) {
  const [menuPlaylistId, setMenuPlaylistId] = useState<string | number | null>(
    null
  );
  useEffect(() => {
    if (menuPlaylistId === null) return;
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.("[data-playlist-menu]")) {
        setMenuPlaylistId(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuPlaylistId(null);
      }
    };
    document.addEventListener("pointerdown", handleOutside, true);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutside, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [menuPlaylistId]);
  const [activeFolderId, setActiveFolderId] = useState<string>("all");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [playlistFilterQuery, setPlaylistFilterQuery] = useState("");
  const [playlistSortBy, setPlaylistSortBy] = useState<"dateAdded" | "title">(
    "dateAdded"
  );
  const [trackFilterQuery, setTrackFilterQuery] = useState("");
  const [trackSortBy, setTrackSortBy] = useState<LibrarySortKey>("dateAdded");
  const {
    revealed: playlistFilterOpen,
    setRevealed: setPlaylistFilterOpen,
    pullDownHandlers: playlistPullHandlers,
  } = usePullDownReveal();
  const {
    revealed: trackFilterOpen,
    setRevealed: setTrackFilterOpen,
    pullDownHandlers: trackPullHandlers,
  } = usePullDownReveal();

  const swipeBackHandlers = useSwipeBack(
    () => onSelectPlaylistId(null),
    Boolean(selectedPlaylist)
  );

  const pinnedIdSet = useMemo(
    () => new Set(pins.map((p) => `${p.type}:${p.id}`)),
    [pins]
  );

  const visiblePlaylists = useMemo(() => {
    const q = playlistFilterQuery.trim().toLowerCase();
    const list = activePlaylists.filter((pl) => {
      if (activeFolderId !== "all" && (pl.folderId || "") !== activeFolderId) {
        return false;
      }
      if (q && !pl.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    if (playlistSortBy === "title") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return [...list].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }, [activePlaylists, activeFolderId, playlistFilterQuery, playlistSortBy]);

  const filteredSelectedTracks = useMemo(() => {
    if (!trackFilterQuery.trim() && trackSortBy === "dateAdded") {
      return selectedPlaylistTracks;
    }
    return filterAndSortTracks(
      selectedPlaylistTracks,
      trackFilterQuery,
      trackSortBy
    );
  }, [selectedPlaylistTracks, trackFilterQuery, trackSortBy]);

  return (
    <div
      className="space-y-4"
      {...swipeBackHandlers}
      {...(selectedPlaylist ? trackPullHandlers : playlistPullHandlers)}
    >
      {selectedPlaylist ? (
        <>
          {/* Editorial Playlist Hero Header */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectPlaylistId(null)}
                aria-label="Back to Playlists"
                className="pulse-liquid-glass inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-900 dark:text-white transition active:scale-95"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              {selectedPlaylistTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onDownloadBatch(selectedPlaylistTracks)}
                  className="pulse-liquid-glass inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-zinc-900 dark:text-white transition active:scale-95"
                >
                  <Download className="h-4 w-4" />
                  Save Offline
                </button>
              )}
            </div>

            {(() => {
              const coverImgs = Array.from(
                new Set(
                  selectedPlaylistTracks
                    .map((t) => t.image)
                    .filter((img): img is string => Boolean(img))
                )
              ).slice(0, 4);
              const totalDur = selectedPlaylistTracks.reduce(
                (acc, t) => acc + (t.duration || 0),
                0
              );
              return (
                <div className="flex flex-col items-center text-center space-y-3 pt-1">
                  <div className="h-44 w-44 overflow-hidden rounded-3xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 shadow-xl">
                    {coverImgs.length >= 4 ? (
                      <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                        {coverImgs.map((src, i) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            key={i}
                            src={src}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ))}
                      </div>
                    ) : coverImgs[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverImgs[0]}
                        alt={selectedPlaylist.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-300 dark:text-zinc-600">
                        <ListMusic className="h-14 w-14" />
                      </div>
                    )}
                  </div>

                  {editingPlaylistName !== null ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        onRenamePlaylist(editingPlaylistName);
                      }}
                      className="flex w-full max-w-xs items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editingPlaylistName}
                        onChange={(e) => onEditingPlaylistNameChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") onEditingPlaylistNameChange(null);
                        }}
                        className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-base font-bold text-zinc-900 dark:text-zinc-100 outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Save playlist name"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-center gap-1.5">
                      <h2 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
                        {selectedPlaylist.name}
                      </h2>
                      <button
                        type="button"
                        onClick={() =>
                          onEditingPlaylistNameChange(selectedPlaylist.name)
                        }
                        aria-label="Rename playlist"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {selectedPlaylistTracks.length}{" "}
                    {selectedPlaylistTracks.length === 1 ? "track" : "tracks"}
                    {totalDur > 0 ? ` · ${formatDuration(totalDur)}` : ""}
                  </p>

                  {selectedPlaylistTracks.length > 0 && (
                    <div className="flex items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => onPlayAll(selectedPlaylistTracks, 0, true)}
                        aria-label="Shuffle playlist"
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-white transition hover:bg-zinc-300/80 dark:hover:bg-zinc-700 active:scale-95"
                      >
                        <Shuffle className="h-4.5 w-4.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayAll(selectedPlaylistTracks, 0, false)}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-zinc-950 dark:bg-white px-9 text-sm font-semibold text-white dark:text-zinc-950 shadow-md transition active:scale-95"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadBatch(selectedPlaylistTracks)}
                        aria-label="Download all"
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-white transition hover:bg-zinc-300/80 dark:hover:bg-zinc-700 active:scale-95"
                      >
                        <Download className="h-4.5 w-4.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {selectedPlaylist.id !== undefined && onToggleExcludeFromTaste && (
                      <button
                        type="button"
                        onClick={() =>
                          onToggleExcludeFromTaste(
                            selectedPlaylist.id!,
                            !selectedPlaylist.excludeFromTaste
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          selectedPlaylist.excludeFromTaste
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                        }`}
                      >
                        <Sparkles className="h-3 w-3" />
                        {selectedPlaylist.excludeFromTaste
                          ? "Excluded from Taste / Radio"
                          : "Include in Taste / Radio"}
                      </button>
                    )}
                    {onSmartReorderPlaylist && selectedPlaylistTracks.length > 2 && (
                      <button
                        type="button"
                        onClick={onSmartReorderPlaylist}
                        className="inline-flex items-center gap-1 rounded-full bg-cyan-500/12 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 transition hover:bg-cyan-500/20 active:scale-95"
                      >
                        <ArrowUpDown className="h-3 w-3" />
                        Smart Reorder
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {selectedPlaylistTracks.length === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-400">
              This playlist is empty. Add songs from Discover or Likes.
            </p>
          ) : (
            <>
              <PullDownFilterBar
                open={trackFilterOpen}
                onToggleOpen={setTrackFilterOpen}
                query={trackFilterQuery}
                onQueryChange={setTrackFilterQuery}
                sortBy={trackSortBy}
                onSortChange={setTrackSortBy}
                placeholder="Search in playlist..."
              />
              {filteredSelectedTracks.length === 0 ? (
                <p className="py-10 text-center text-sm text-zinc-400">
                  No tracks match &ldquo;{trackFilterQuery}&rdquo;
                </p>
              ) : (
                <VirtualizedTrackList
                  items={filteredSelectedTracks}
                  getKey={(track) => `${selectedPlaylistId}-${track.id}`}
                  renderItem={(track, idx) => (
                    <TrackRow
                      track={track}
                      isActive={currentTrackId === track.id}
                      isPlaying={isPlaying}
                      isLiked={likedIdSet.has(track.id)}
                      isDownloaded={offlineIdSet.has(track.id)}
                      downloadProgress={downloadProgress[track.id]}
                      downloadStatus={downloadStatus[track.id]}
                      downloadError={downloadErrors[track.id]}
                      onPlay={() => onPlayAll(filteredSelectedTracks, idx)}
                      onPlayNext={onPlayNext}
                      onAddToQueue={onAddToQueue}
                      onToggleLike={onToggleLike}
                      onDownload={onDownload}
                      onCancelDownload={onCancelDownload}
                      onAddToPlaylist={onAddToPlaylist}
                      onGoToArtist={onGoToArtist}
                      onGoToAlbum={onGoToAlbum}
                      onMoveUp={
                        idx > 0 && !trackFilterQuery && trackSortBy === "dateAdded"
                          ? () => onMovePlaylistTrack(idx, -1)
                          : undefined
                      }
                      onMoveDown={
                        idx < selectedPlaylistTracks.length - 1 &&
                        !trackFilterQuery &&
                        trackSortBy === "dateAdded"
                          ? () => onMovePlaylistTrack(idx, 1)
                          : undefined
                      }
                      onRemove={() => onRemoveTrackFromPlaylist(track)}
                    />
                  )}
                />
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                Playlists
              </h2>
              {isSignedIn && cloudSyncStatus === "synced" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Check className="h-3 w-3" />
                  Synced to cloud
                </span>
              )}
              {isSignedIn && cloudSyncStatus === "syncing" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Syncing…
                </span>
              )}
              {isSignedIn && cloudSyncStatus === "failed" && (
                <button
                  type="button"
                  onClick={onRetryCloudSync}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950"
                >
                  Not synced - retry
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {onOpenAiPlaylist && (
                <button
                  type="button"
                  onClick={onOpenAiPlaylist}
                  className="inline-flex items-center gap-1 rounded-full bg-cyan-500/12 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 transition hover:bg-cyan-500/20 active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Playlist
                </button>
              )}
              {onOpenLiveJam && (
                <button
                  type="button"
                  onClick={onOpenLiveJam}
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
                >
                  <Radio className="h-3.5 w-3.5 text-cyan-500" />
                  Live Jam
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newPlaylistName.trim()) return;
              await onCreatePlaylist(newPlaylistName);
              onNewPlaylistNameChange("");
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              id="new-playlist-name"
              name="playlistName"
              type="text"
              value={newPlaylistName}
              onChange={(e) => onNewPlaylistNameChange(e.target.value)}
              placeholder="Create a new playlist..."
              className="min-w-0 flex-1 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 dark:focus:border-zinc-500 focus:bg-white dark:focus:bg-zinc-800"
            />
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="pulse-accent-btn inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2.5 text-sm font-medium transition active:scale-95 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                New
              </button>
              <button
                type="button"
                onClick={onOpenImportPlaylist}
                className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2.5 text-sm font-medium text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
              >
                <Link2 className="h-4 w-4" />
                Import
              </button>
            </div>
          </form>

          {pins.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Pinned ({pins.length}/6)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {pins.map((pin) => (
                  <div
                    key={`${pin.type}:${pin.id}`}
                    className="group relative flex items-center gap-2.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-2 pr-8"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPin?.(pin)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-800">
                        {pin.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pin.image}
                            alt={pin.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Pin className="h-4 w-4 text-zinc-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {pin.title}
                        </p>
                        <p className="truncate text-[10px] uppercase tracking-wide text-zinc-400">
                          {pin.type}
                        </p>
                      </div>
                    </button>
                    {onTogglePin && (
                      <button
                        type="button"
                        onClick={() => onTogglePin(pin)}
                        aria-label={`Unpin ${pin.title}`}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <PinOff className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(folders.length > 0 || onCreateFolder) && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveFolderId("all")}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    activeFolderId === "all"
                      ? "pulse-accent-btn"
                      : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                  }`}
                >
                  All
                </button>
                {folders.map((folder) => (
                  <div
                    key={folder.id}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      activeFolderId === folder.id
                        ? "pulse-accent-btn"
                        : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveFolderId(folder.id)}
                      className="inline-flex items-center gap-1"
                    >
                      <Folder className="h-3 w-3" />
                      {folder.name}
                    </button>
                    {onDeleteFolder && activeFolderId === folder.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFolderId("all");
                          onDeleteFolder(folder.id);
                        }}
                        aria-label={`Delete folder ${folder.name}`}
                        className="ml-0.5 rounded-full p-0.5 opacity-75 hover:opacity-100"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                {onCreateFolder && (
                  <button
                    type="button"
                    onClick={() => setCreatingFolder((prev) => !prev)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    <FolderPlus className="h-3 w-3" />
                    Folder
                  </button>
                )}
              </div>
              {creatingFolder && onCreateFolder && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newFolderName.trim();
                    if (!trimmed) return;
                    onCreateFolder(trimmed);
                    setNewFolderName("");
                    setCreatingFolder(false);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="New folder name..."
                    className="min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none"
                  />
                  <button
                    type="submit"
                    className="pulse-accent-btn rounded-xl px-3 py-1.5 text-xs font-semibold"
                  >
                    Create
                  </button>
                </form>
              )}
            </div>
          )}

          {activePlaylists.length > 0 && (
            <PullDownFilterBar
              open={playlistFilterOpen}
              onToggleOpen={setPlaylistFilterOpen}
              query={playlistFilterQuery}
              onQueryChange={setPlaylistFilterQuery}
              sortBy={playlistSortBy}
              onSortChange={setPlaylistSortBy}
              placeholder="Search playlists..."
              sortOptions={[
                { key: "dateAdded", label: "Date Added" },
                { key: "title", label: "Title" },
              ]}
            />
          )}

          {visiblePlaylists.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <ListMusic className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-700" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No playlists yet
              </p>
              <p className="text-xs text-zinc-400">
                Mix JioSaavn and YouTube tracks into custom playlists.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {visiblePlaylists.map((pl) => {
                const plIdStr = pl.id !== undefined ? String(pl.id) : "";
                const isPinned = pinnedIdSet.has(`playlist:${plIdStr}`);
                const cloudMeta =
                  pl.id !== undefined ? playlistMetaById[String(pl.id)] : undefined;
                const localTracks = !isSignedIn
                  ? allPlaylistTracks.filter((t) => t.playlistId === pl.id)
                  : [];
                const count = isSignedIn
                  ? cloudMeta?.count ?? null
                  : localTracks.length;
                const coverImage = isSignedIn
                  ? cloudMeta?.coverImage
                  : localTracks.find((t) => Boolean(t.image))?.image;
                const menuOpen = menuPlaylistId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className="relative flex items-center justify-between rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 transition hover:bg-zinc-50 dark:hover:bg-zinc-800/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMenuPlaylistId(null);
                        if (pl.id) onSelectPlaylistId(pl.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200/60 dark:border-zinc-700/60">
                        {coverImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={coverImage}
                            alt={pl.name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <ListMusic className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {pl.name}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {count === null
                            ? "Cloud playlist"
                            : `${count} ${count === 1 ? "track" : "tracks"}`}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                    </button>
                    <button
                      type="button"
                      data-playlist-menu="true"
                      onClick={() =>
                        setMenuPlaylistId((prev) =>
                          prev === pl.id ? null : (pl.id ?? null)
                        )
                      }
                      aria-label="Playlist options"
                      className="ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200 active:scale-95"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    {menuOpen && pl.id && (
                      <div
                        data-playlist-menu="true"
                        className="absolute right-3 top-14 z-20 min-w-[200px] overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-1 shadow-lg"
                      >
                        {onTogglePin && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuPlaylistId(null);
                              onTogglePin({
                                id: plIdStr,
                                type: "playlist",
                                title: pl.name,
                                image: coverImage,
                              });
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            {isPinned ? (
                              <>
                                <PinOff className="h-3.5 w-3.5" />
                                Unpin playlist
                              </>
                            ) : (
                              <>
                                <Pin className="h-3.5 w-3.5" />
                                Pin to top
                              </>
                            )}
                          </button>
                        )}
                        {onToggleExcludeFromTaste && (
                          <button
                            type="button"
                            onClick={() => {
                              const id = pl.id;
                              setMenuPlaylistId(null);
                              if (id) {
                                onToggleExcludeFromTaste(
                                  id,
                                  !pl.excludeFromTaste
                                );
                              }
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {pl.excludeFromTaste
                              ? "Include in Taste / Radio"
                              : "Exclude from Taste / Radio"}
                          </button>
                        )}
                        {onAssignPlaylistFolder && folders.length > 0 && (
                          <div className="border-t border-zinc-100 dark:border-zinc-800 my-1 pt-1">
                            <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              Move to folder
                            </p>
                            {pl.folderId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const id = pl.id;
                                  setMenuPlaylistId(null);
                                  if (id) onAssignPlaylistFolder(id, "");
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                None
                              </button>
                            )}
                            {folders.map((folder) => (
                              <button
                                key={folder.id}
                                type="button"
                                onClick={() => {
                                  const id = pl.id;
                                  setMenuPlaylistId(null);
                                  if (id) onAssignPlaylistFolder(id, folder.id);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <span className="truncate">{folder.name}</span>
                                {pl.folderId === folder.id && (
                                  <Check className="h-3 w-3 text-cyan-500" />
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const id = pl.id;
                            setMenuPlaylistId(null);
                            if (id) onDeletePlaylist(id);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete playlist
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
