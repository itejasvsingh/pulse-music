"use client";

import { motion } from "framer-motion";
import { Loader2, Music2, Pause, Play, SkipForward } from "lucide-react";
import { useState } from "react";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { PULSE_SPRING } from "@/lib/motion";
import type { Track } from "@/lib/types";

interface MiniPlayerBarProps {
  track: Track;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  currentTime?: number;
  duration?: number;
  onOpenNowPlaying: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
}

export function MiniPlayerBar({
  track,
  isPlaying,
  isLoadingTrack,
  currentTime = 0,
  duration = 0,
  onOpenNowPlaying,
  onTogglePlay,
  onNext,
}: MiniPlayerBarProps) {
  const [imgErrorSrc, setImgErrorSrc] = useState<string | null>(null);
  const artworkSrc = useOfflineArtworkUrl(track.id, track.image);
  const showArtwork = Boolean(artworkSrc) && imgErrorSrc !== artworkSrc;
  const effectiveDuration = duration > 0 ? duration : track.duration || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  return (
    <motion.div
      drag="y"
      dragConstraints={{ top: -70, bottom: 0 }}
      dragElastic={0.35}
      dragSnapToOrigin
      onDragEnd={(_, info) => {
        if (info.offset.y < -35 || info.velocity.y < -300) {
          onOpenNowPlaying();
        }
      }}
      transition={PULSE_SPRING}
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl px-3 pb-2 touch-pan-x"
    >
      <div
        className="relative overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-[var(--surface-elevated)] p-2 backdrop-blur-xl"
        style={{ boxShadow: "var(--shadow-player)" }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenNowPlaying}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <motion.div
              layoutId="pulse-player-artwork"
              transition={PULSE_SPRING}
              className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800 ring-1 ring-black/5 dark:ring-white/10"
            >
              {showArtwork ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={artworkSrc}
                  alt={track.title}
                  onError={() => setImgErrorSrc(artworkSrc)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                  <Music2 className="h-5 w-5" />
                </div>
              )}
            </motion.div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {track.title}
              </p>
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                {track.artist}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={isLoadingTrack}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="pulse-accent-btn flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95"
            >
              {isLoadingTrack ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current translate-x-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>
          </div>
        </div>

        {/* Live playback progress bar */}
        <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-zinc-800">
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{
              width: `${progressPct}%`,
              background: "var(--accent-gradient)",
            }}
          />
        </div>
      </div>
    </motion.div>
  );
}
