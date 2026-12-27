"use client";

import { useScrollLock } from "@/hooks/useScrollLock";
import { ChevronDown, ChevronUp, Link2, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Track } from "@/lib/types";

interface ImportResult {
  playlistName: string;
  matched: Track[];
  unmatched: Array<{ title: string; artist: string }>;
}

interface ImportPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onSavePlaylist: (
    playlistName: string,
    tracks: Track[]
  ) => Promise<void>;
}

export function ImportPlaylistModal({
  open,
  onClose,
  onSavePlaylist,
}: ImportPlaylistModalProps) {
  useScrollLock(open);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportResult | null>(null);
  const [showUnmatched, setShowUnmatched] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    setShowUnmatched(false);

    try {
      const res = await fetch("/api/playlists/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = (await res.json()) as ImportResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Import failed");
      }
      if (!data.matched || data.matched.length === 0) {
        setSummary(data);
        setError("None of the tracks in this playlist could be matched.");
        return;
      }

      await onSavePlaylist(data.playlistName, data.matched);
      setSummary(data);
      setUrl("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not import playlist"
      );
    } finally {
      setBusy(false);
    }
  };

  const totalCount = summary
    ? summary.matched.length + summary.unmatched.length
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import playlist"
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-900 p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Import Playlist
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
          Paste a public Spotify or YouTube Music playlist link. Pulse will
          match each song to playable tracks.
        </p>

        <form onSubmit={handleImport} className="flex gap-2">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://open.spotify.com/playlist/..."
            required
            className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
          />
          <button
            type="submit"
            disabled={!url.trim() || busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-sm font-medium text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import"}
          </button>
        </form>

        {busy && (
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
            Fetching playlist and matching tracks... this may take a few seconds.
          </p>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {summary && summary.matched.length > 0 && (
          <div className="mt-4 space-y-2 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3.5">
            <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
              Saved &ldquo;{summary.playlistName}&rdquo;
            </p>
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              {summary.matched.length}/{totalCount} tracks imported
              {summary.unmatched.length > 0
                ? `, ${summary.unmatched.length} couldn't be matched`
                : ""}
            </p>

            {summary.unmatched.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowUnmatched((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 underline"
                >
                  {showUnmatched ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      Hide unmatched
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      View unmatched ({summary.unmatched.length})
                    </>
                  )}
                </button>
                {showUnmatched && (
                  <ul className="mt-2 max-h-36 overflow-y-auto space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                    {summary.unmatched.map((item, i) => (
                      <li key={i} className="truncate">
                        {item.title} — {item.artist}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
