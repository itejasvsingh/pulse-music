"use client";

import { useScrollLock } from "@/hooks/useScrollLock";
import { Download, Loader2, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  renderLyricShareCard,
  renderStatsShareCard,
} from "@/lib/share-card";
import { getNativePlayer } from "@/lib/native-player";
import type { ListeningStatsSummary, Track } from "@/lib/types";

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  lyricLines?: string[];
  stats?: ListeningStatsSummary | null;
}

export function ShareCardModal({
  open,
  onClose,
  track,
  lyricLines = [],
  stats = null,
}: ShareCardModalProps) {
  useScrollLock(open);
  const [mode, setMode] = useState<"lyric" | "stats">(
    track ? "lyric" : "stats"
  );
  const [result, setResult] = useState<{
    key: string;
    previewUrl: string | null;
    blob: Blob | null;
  }>({ key: "", previewUrl: null, blob: null });

  const activeKey = `${open}:${mode}:${track?.id ?? ""}:${lyricLines.join("|")}:${stats?.monthKey ?? ""}`;
  const generating = open && result.key !== activeKey;
  const previewUrl = result.key === activeKey ? result.previewUrl : null;
  const blob = result.key === activeKey ? result.blob : null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let objUrl: string | null = null;

    const build = async () => {
      if (mode === "stats" && stats) {
        return renderStatsShareCard(stats);
      }
      if (track) {
        return renderLyricShareCard({
          track,
          lines:
            lyricLines.length > 0
              ? lyricLines
              : [`Listening to ${track.title}`, `by ${track.artist}`],
        });
      }
      if (stats) {
        return renderStatsShareCard(stats);
      }
      return null;
    };

    void build()
      .then((b) => {
        if (cancelled || !b) return;
        objUrl = URL.createObjectURL(b);
        setResult({ key: activeKey, previewUrl: objUrl, blob: b });
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ key: activeKey, previewUrl: null, blob: null });
        }
      });

    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [open, activeKey, mode, track, lyricLines, stats]);

  if (!open) return null;

  const handleDownload = () => {
    if (!previewUrl) return;
    const name = mode === "stats" ? "pulse-stats-card.png" : "pulse-lyric-card.png";
    const native = getNativePlayer();
    if (native && blob) {
      void native.saveFile(name, blob);
      return;
    }
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = name;
    a.click();
  };

  const handleNativeShare = async () => {
    if (!blob) return;
    const file = new File(
      [blob],
      mode === "stats" ? "pulse-stats.png" : "pulse-lyric.png",
      { type: "image/png" }
    );
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      navigator.canShare?.({ files: [file] })
    ) {
      await navigator.share({
        files: [file],
        title: track ? `${track.title} — Pulse` : "My Pulse Top Rotation",
      }).catch(() => {});
    } else {
      handleDownload();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
            Share Card
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {track && stats && (
          <div className="inline-flex w-full rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1">
            <button
              type="button"
              onClick={() => setMode("lyric")}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                mode === "lyric"
                  ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                  : "text-zinc-500"
              }`}
            >
              Lyric Card
            </button>
            <button
              type="button"
              onClick={() => setMode("stats")}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                mode === "stats"
                  ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                  : "text-zinc-500"
              }`}
            >
              Stats Card
            </button>
          </div>
        )}

        <div className="flex items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-950 p-3 min-h-[280px]">
          {generating ? (
            <Loader2 className="h-7 w-7 animate-spin text-zinc-500 dark:text-zinc-400" />
          ) : previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt="Generated share card"
              className="max-h-[340px] rounded-xl shadow-lg object-contain"
            />
          ) : null}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!blob}
            onClick={handleNativeShare}
            className="pulse-accent-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            <Share2 className="h-4 w-4" />
            Share Image
          </button>
          <button
            type="button"
            disabled={!previewUrl}
            onClick={handleDownload}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-4 py-2.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200"
          >
            <Download className="h-4 w-4" />
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
