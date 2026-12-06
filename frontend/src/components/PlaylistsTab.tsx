"use client";

import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  Link2,
  ListMusic,
  Loader2,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { PlaylistTrackRecord } from "@/lib/db";
import type { Track } from "@/lib/types";

interface PlaylistItem {
  id?: string | number;
  name: string;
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
  onPlayAll: (tracks: Track[], index: number) => void;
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
}: PlaylistsTabProps) {
  const [menuPlaylistId, setMenuPlaylistId] = useState<string | number | null>(
    null
  );
  const swipeBackHandlers = useSwipeBack(
    () => onSelectPlaylistId(null),
    Boolean(selectedPlaylist)
  );

  return (
    <div className="space-y-4" {...swipeBackHandlers}>
      {selectedPlaylist ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectPlaylistId(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Playlists
            </button>
            {selectedPlaylistTracks.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDownloadBatch(selectedPlaylistTracks)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download all
                </button>
                <button
                  type="button"
                  onClick={() => onPlayAll(selectedPlaylistTracks, 0)}
                  className="pulse-accent-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition active:scale-95"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Play All
                </button>
              </div>
            )}
          </div>

          <div>
            {editingPlaylistName !== null ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onRenamePlaylist(editingPlaylistName);
                }}
                className="flex items-center gap-2"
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
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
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
            <p className="text-xs text-zinc-500">
              {selectedPlaylistTracks.length}{" "}
              {selectedPlaylistTracks.length === 1 ? "track" : "tracks"}
            </p>
          </div>

          {selectedPlaylistTracks.length === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-400">
              This playlist is empty. Add songs from Discover or Likes.
            </p>
          ) : (
            <VirtualizedTrackList
              items={selectedPlaylistTracks}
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
                  onPlay={() => onPlayAll(selectedPlaylistTracks, idx)}
                  onPlayNext={onPlayNext}
                  onAddToQueue={onAddToQueue}
                  onToggleLike={onToggleLike}
                  onDownload={onDownload}
                  onCancelDownload={onCancelDownload}
                  onAddToPlaylist={onAddToPlaylist}
                  onMoveUp={
                    idx > 0 ? () => onMovePlaylistTrack(idx, -1) : undefined
                  }
                  onMoveDown={
                    idx < selectedPlaylistTracks.length - 1
                      ? () => onMovePlaylistTrack(idx, 1)
                      : undefined
                  }
                  onRemove={() => onRemoveTrackFromPlaylist(track)}
                />
              )}
            />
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

          {activePlaylists.length === 0 ? (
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
              {activePlaylists.map((pl) => {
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
                      <div className="absolute right-3 top-14 z-20 min-w-[160px] overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-1 shadow-lg">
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
