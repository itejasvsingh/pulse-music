"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Maximize2,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { extractArtworkAccentColor } from "@/lib/artwork-color";
import { PULSE_SPRING } from "@/lib/motion";
import type { Track } from "@/lib/types";

interface DynamicIslandProps {
  track: Track | null;
  isPlaying: boolean;
  isLoadingTrack: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onOpenNowPlaying: () => void;
}

export function DynamicIsland({
  track,
  isPlaying,
  isLoadingTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onOpenNowPlaying,
}: DynamicIslandProps) {
  const [expanded, setExpanded] = useState(false);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const [artworkColor, setArtworkColor] = useState<string | null>(null);
  const artworkSrc = useOfflineArtworkUrl(track?.id, track?.image);
  const showArt = Boolean(artworkSrc) && imgErr !== artworkSrc;

  useEffect(() => {
    let cancelled = false;
    if (!showArt || !artworkSrc) {
      return;
    }
    void extractArtworkAccentColor(artworkSrc).then((color) => {
      if (!cancelled) setArtworkColor(color);
    });
    return () => {
      cancelled = true;
    };
  }, [showArt, artworkSrc]);

  if (!track) return null;

  return (
    <div className="relative flex items-center justify-center">
      {expanded && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setExpanded(false)}
        />
      )}

      {/* Compact Pill */}
      <motion.button
        type="button"
        layout
        transition={PULSE_SPRING}
        onClick={() => setExpanded((prev) => !prev)}
        aria-label="Toggle Dynamic Island player"
        className="relative z-40 flex items-center gap-2 rounded-full border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-white shadow-lg active:scale-95"
      >
        <div className="h-5 w-5 shrink-0 overflow-hidden rounded-full bg-zinc-800">
          {showArt ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={artworkSrc}
              alt={track.title}
              onError={() => setImgErr(artworkSrc)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-400">
              <Music2 className="h-3 w-3" />
            </div>
          )}
        </div>

        <span className="max-w-[84px] sm:max-w-[140px] truncate text-[11px] font-semibold tracking-tight text-zinc-100">
          {track.title}
        </span>

        {/* Live Audio Visualizer Bars */}
        <div className="flex h-3 items-end gap-[2px] pr-0.5" aria-hidden="true">
          <span
            className={`w-[2px] rounded-full bg-cyan-400 transition-all ${
              isPlaying ? "h-3 animate-pulse" : "h-1 opacity-50"
            }`}
          />
          <span
            className={`w-[2px] rounded-full bg-sky-400 transition-all ${
              isPlaying ? "h-2 animate-pulse" : "h-1.5 opacity-50"
            }`}
          />
          <span
            className={`w-[2px] rounded-full bg-rose-400 transition-all ${
              isPlaying ? "h-2.5 animate-pulse" : "h-1 opacity-50"
            }`}
          />
        </div>
      </motion.button>

      {/* Expanded Dynamic Island Card */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -6 }}
            transition={PULSE_SPRING}
            className="fixed left-1/2 top-[calc(0.5rem+env(safe-area-inset-top))] z-50 w-[min(92vw,340px)] -translate-x-1/2 rounded-[28px] border border-white/15 bg-zinc-950/95 p-3.5 text-white shadow-2xl backdrop-blur-2xl"
            style={
              artworkColor
                ? {
                    backgroundImage: `radial-gradient(circle at 20% 25%, ${artworkColor}40 0%, transparent 68%)`,
                  }
                : undefined
            }
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  onOpenNowPlaying();
                }}
                className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-zinc-800 ring-1 ring-white/10"
              >
                {showArt ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={artworkSrc}
                    alt={track.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-400">
                    <Music2 className="h-5 w-5" />
                  </div>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-white">
                  {track.title}
                </p>
                <p className="truncate text-xs text-zinc-400">{track.artist}</p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  onOpenNowPlaying();
                }}
                aria-label="Open full player"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-zinc-200 hover:bg-white/20"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between px-4">
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous track"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10 active:scale-95"
              >
                <SkipBack className="h-5 w-5 fill-current" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={isLoadingTrack}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-950 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next track"
                className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10 active:scale-95"
              >
                <SkipForward className="h-5 w-5 fill-current" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
