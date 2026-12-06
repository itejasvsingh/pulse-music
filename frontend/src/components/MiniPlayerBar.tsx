"use client";

import { motion } from "framer-motion";
import { ListMusic, Loader2, Music2, Pause, Play, SkipForward } from "lucide-react";
import { useRef, useState, type TouchEvent } from "react";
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
  onOpenQueue?: () => void;
  onTogglePlay: () => void;
  onPrev?: () => void;
  onNext: () => void;
}

export function MiniPlayerBar({
  track,
  isPlaying,
  isLoadingTrack,
  currentTime = 0,
  duration = 0,
  onOpenNowPlaying,
  onOpenQueue,
  onTogglePlay,
  onPrev,
  onNext,
}: MiniPlayerBarProps) {
  const [imgErrorSrc, setImgErrorSrc] = useState<string | null>(null);
  const [swipeX, setSwipeX] = useState(0);
  const [swipingX, setSwipingX] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const artworkSrc = useOfflineArtworkUrl(track.id, track.image);
  const showArtwork = Boolean(artworkSrc) && imgErrorSrc !== artworkSrc;
  const effectiveDuration = duration > 0 ? duration : track.duration || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    setSwipingX(false);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (!swipingX && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setSwipingX(true);
    }
    if (swipingX) {
      setSwipeX(Math.max(-90, Math.min(90, dx)));
    }
  };

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return;
    touchStartRef.current = null;
    if (swipingX) {
      if (swipeX <= -45) {
        onNext();
      } else if (swipeX >= 45) {
        onPrev?.();
      }
      setSwipingX(false);
      setSwipeX(0);
    }
  };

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
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      transition={PULSE_SPRING}
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl px-3 pb-2"
    >
      <div
        className="relative overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-[var(--surface-elevated)] p-2 backdrop-blur-xl"
        style={{
          boxShadow: "var(--shadow-player)",
          transform: swipeX !== 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swipingX ? "none" : "transform 180ms ease-out",
        }}
      >
        <div className="flex items-center gap-2.5 sm:gap-3">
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

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {onOpenQueue && (
              <button
                type="button"
                onClick={onOpenQueue}
                aria-label="Open queue"
                className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-600 dark:text-zinc-300 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95"
              >
                <ListMusic className="h-4.5 w-4.5" />
              </button>
            )}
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
