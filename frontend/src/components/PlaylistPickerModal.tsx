"use client";

import { useScrollLock } from "@/hooks/useScrollLock";
import { ListMusic, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Track } from "@/lib/types";

export interface PickerPlaylistItem {
  id?: string | number;
  name: string;
}

interface PlaylistPickerModalProps {
  track: Track | null;
  playlists: PickerPlaylistItem[];
  onClose: () => void;
  onSelectPlaylist: (
    playlistId: string | number,
    track: Track
  ) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<string | number>;
}

export function PlaylistPickerModal({
  track,
  playlists,
  onClose,
  onSelectPlaylist,
  onCreatePlaylist,
}: PlaylistPickerModalProps) {
  useScrollLock(track !== null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [track, onClose]);

  if (!track) return null;

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const playlistId = await onCreatePlaylist(trimmed);
      await onSelectPlaylist(playlistId, track);
      setNewName("");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add to playlist"
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-900 p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Add to Playlist
            </h3>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
              {track.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist picker"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreateAndAdd} className="flex gap-2 mb-4">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name..."
            className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
          />
          <button
            type="submit"
            disabled={!newName.trim() || busy}
            className="flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-sm font-medium text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            Create
          </button>
        </form>

        <div className="max-h-60 overflow-y-auto space-y-1">
          {playlists.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No playlists yet. Create one above.
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busy || !pl.id}
                onClick={async () => {
                  if (!pl.id) return;
                  setBusy(true);
                  try {
                    await onSelectPlaylist(pl.id, track);
                    onClose();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-200 dark:active:bg-zinc-700"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  <ListMusic className="h-4 w-4" />
                </div>
                <span className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
                  {pl.name}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
