"use client";

import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  Heart,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";
import type { RepeatMode, Track } from "@/lib/types";

interface NowPlayingSheetProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  isOfflinePlayback: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isDownloaded: boolean;
  downloadProgress?: number;
  queue: Track[];
  queueIndex: number;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onSelectQueueIndex: (index: number) => void;
}

export function NowPlayingSheet({
  open,
  track,
  isPlaying,
  isOfflinePlayback,
  currentTime,
  duration,
  shuffle,
  repeatMode,
  isLiked,
  isDownloaded,
  downloadProgress,
  queue,
  queueIndex,
  onClose,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onDownload,
  onSelectQueueIndex,
}: NowPlayingSheetProps) {
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !track) return null;

  const isDownloading =
    typeof downloadProgress === "number" && downloadProgress < 100;
  const effectiveDuration = duration > 0 ? duration : track.duration || 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse player"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
        >
          <ChevronDown className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center">
          <span className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Now Playing
          </span>
          {isOfflinePlayback && (
            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              <WifiOff className="h-3 w-3" />
              Offline
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowQueue((prev) => !prev)}
          aria-label="Toggle queue"
          className={`flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95 ${
            showQueue
              ? "bg-zinc-900 text-white"
              : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
          }`}
        >
          <ListMusic className="h-5 w-5" />
        </button>
      </div>

      {showQueue ? (
        /* Up Next Queue Drawer */
        <div className="flex-1 overflow-y-auto px-5 py-3">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Up Next ({queue.length})
          </h3>
          {queue.length === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-400">
              Queue is empty.
            </p>
          ) : (
            <div className="space-y-1.5">
              {queue.map((item, idx) => {
                const active = idx === queueIndex;
                return (
                  <button
                    key={`${item.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectQueueIndex(idx)}
                    className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition ${
                      active
                        ? "bg-zinc-100 ring-1 ring-zinc-200"
                        : "hover:bg-zinc-50"
                    }`}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.image}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Music2 className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-medium ${
                          active ? "text-zinc-950" : "text-zinc-800"
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-zinc-500">
                        {item.artist}
                      </p>
                    </div>
                    <span className="text-xs text-zinc-400">
                      {formatDuration(item.duration)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Main Artwork & Controls */
        <div className="flex flex-1 flex-col justify-between px-6 pb-8 pt-2 max-w-lg mx-auto w-full">
          {/* Album Art */}
          <div className="flex flex-1 items-center justify-center py-4">
            <div className="aspect-square w-full max-w-[340px] overflow-hidden rounded-3xl bg-zinc-100 shadow-xl ring-1 ring-zinc-200/80">
              {track.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={track.image}
                  alt={track.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-300">
                  <Music2 className="h-20 w-20" />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-6">
            {/* Title, Artist & Quick Actions */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {track.title}
                </h2>
                <p className="truncate text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {track.artist}
                </p>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDownload(track)}
                  disabled={isDownloading || isDownloaded}
                  aria-label="Download offline"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 transition hover:bg-zinc-200 active:scale-95"
                >
                  {isDownloading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : isDownloaded ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <ArrowDownToLine className="h-5 w-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label="Toggle like"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 transition hover:bg-zinc-200 active:scale-95"
                >
                  <Heart
                    className={`h-5 w-5 ${
                      isLiked
                        ? "fill-rose-500 text-rose-500"
                        : "text-zinc-600"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Seek Slider */}
            <div className="space-y-1.5">
              <input
                type="range"
                aria-label="Seek audio position"
                min={0}
                max={effectiveDuration || 100}
                step={1}
                value={Math.min(currentTime, effectiveDuration || 100)}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="pulse-slider w-full"
              />
              <div className="flex justify-between text-xs font-medium text-zinc-400 tabular-nums">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Toggle shuffle"
                className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                  shuffle
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-400 hover:text-zinc-700"
                }`}
              >
                <Shuffle className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous track"
                className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-800 transition hover:bg-zinc-100 active:scale-95"
              >
                <SkipBack className="h-7 w-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-lg transition hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" />
                ) : (
                  <Play className="h-7 w-7 fill-current translate-x-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onNext}
                aria-label="Next track"
                className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-800 transition hover:bg-zinc-100 active:scale-95"
              >
                <SkipForward className="h-7 w-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                  repeatMode !== "off"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-400 hover:text-zinc-700"
                }`}
              >
                {repeatMode === "one" ? (
                  <Repeat1 className="h-5 w-5" />
                ) : (
                  <Repeat className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
