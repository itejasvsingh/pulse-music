"use client";

import { useScrollLock } from "@/hooks/useScrollLock";
import { Loader2, Play, Plus, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { formatDuration } from "@/lib/format";
import type { Track } from "@/lib/types";

interface AiPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onSavePlaylist: (name: string, tracks: Track[]) => Promise<void>;
  onPlayTracks: (tracks: Track[]) => void;
}

const SUGGESTED_PROMPTS = [
  "90s rainy night Bollywood lo-fi",
  "2000s upbeat gym pop",
  "Late night indie acoustic drive",
  "Energetic retro synthwave",
];

export function AiPlaylistModal({
  open,
  onClose,
  onSavePlaylist,
  onPlayTracks,
}: AiPlaylistModalProps) {
  useScrollLock(open);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultTitle, setResultTitle] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);

  if (!open) return null;

  const handleGenerate = async (customPrompt?: string) => {
    const activePrompt = (customPrompt ?? prompt).trim();
    if (!activePrompt) return;
    setPrompt(activePrompt);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/music/ai-playlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: activePrompt }),
      });
      const data = (await res.json()) as {
        title?: string;
        tracks?: Track[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not generate playlist");
      }
      setResultTitle(data.title || activePrompt);
      setTracks(data.tracks ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (tracks.length === 0) return;
    setSaving(true);
    try {
      await onSavePlaylist(resultTitle || "AI Mix", tracks);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-violet-500" />
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              AI Prompted Playlist
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Playlist"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-2">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe a mood, era, or activity (e.g. 90s rainy night Bollywood lo-fi)..."
              className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base text-zinc-900 dark:text-zinc-100 outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void handleGenerate(p)}
                  className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                >
                  {p}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loading || !prompt.trim()}
              onClick={() => void handleGenerate()}
              className="pulse-accent-btn w-full inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Building playlist...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate Tracks
                </>
              )}
            </button>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}

          {tracks.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {resultTitle} ({tracks.length})
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onPlayTracks(tracks);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Play
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="pulse-accent-btn inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {saving ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {tracks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 dark:border-zinc-800 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {t.title}
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {t.artist} · {t.source === "youtube" ? "YouTube" : "Saavn"}
                      </p>
                    </div>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatDuration(t.duration)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
