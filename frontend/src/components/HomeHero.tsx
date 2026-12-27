"use client";

import { Heart, Loader2, Pause, Play, SkipForward, User } from "lucide-react";
import { useEffect, useRef } from "react";
import { ArtworkCarousel } from "@/components/ArtworkCarousel";
import { Cover } from "@/components/Cover";
import { WaveformScrubber } from "@/components/WaveformScrubber";
import { largeArtwork } from "@/lib/artwork-url";
import { SourceTag } from "@/components/SourceTag";
import { songTitle } from "@/lib/format";
import type { Track } from "@/lib/types";

interface HomeHeroProps {
  track: Track;
  greeting: string;
  /** False when nothing is loaded and this is just the last song played. */
  loaded: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  isLiked: boolean;
  isDownloaded: boolean;
  currentTime: number;
  duration: number;
  subscribePlaybackTime: (listener: (time: number) => void) => () => void;
  onPlayPause: () => void;
  /** The songs either side in the queue: swipe the cover to play them. */
  prevTrack: Track | null;
  nextTrack: Track | null;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onToggleLike: () => void;
  onOpenPlayer: () => void;
  onOpenSettings: () => void;
  /** Tells the page when it can hide the mini player. */
  onVisibleChange: (visible: boolean) => void;
}

const ICON = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition active:scale-95";

/** The song that is playing, or was last, filling the top of Home. */
export function HomeHero({
  track,
  greeting,
  loaded,
  isPlaying,
  isLoading,
  isLiked,
  isDownloaded,
  currentTime,
  duration,
  subscribePlaybackTime,
  onPlayPause,
  prevTrack,
  nextTrack,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onOpenPlayer,
  onOpenSettings,
  onVisibleChange,
}: HomeHeroProps) {
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const onVisibleChangeRef = useRef(onVisibleChange);
  useEffect(() => {
    onVisibleChangeRef.current = onVisibleChange;
  });
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const observer = new IntersectionObserver(([entry]) => onVisibleChangeRef.current(entry.isIntersecting));
    observer.observe(controls);
    return () => {
      observer.disconnect();
      onVisibleChangeRef.current(false);
    };
  }, []);

  return (
    <section
      aria-label={isPlaying ? "Now playing" : "Continue listening"}
      className="relative -mx-4 -mt-[var(--screen-top)] overflow-hidden rounded-b-[2rem] bg-[#14121f] pb-6 text-white sm:mx-0 sm:rounded-[2rem]"
    >
      <ArtworkCarousel
        track={track}
        artworkSrc={track.image}
        prevTrack={prevTrack}
        nextTrack={nextTrack}
        onPrev={onPrev}
        onNext={onNext}
        className="h-[min(100vw,25rem)] touch-pan-y sm:h-[27rem] short:h-36"
        renderCover={(song) => (
          <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(#000_48%,transparent)]">
            <Cover src={largeArtwork(song.image)} trackId={song.id} offline={song.id === track.id && isDownloaded} className="scale-105" />
          </div>
        )}
      >
        {/* The top matches the phone's status bar and keeps the greeting readable on any cover */}
        <div className="absolute inset-0 bg-linear-to-b from-[#14121f] via-transparent via-34% to-[#14121f]/90" />
        <button type="button" onClick={onOpenPlayer} disabled={!loaded} aria-label="Open player" className="absolute inset-0" />
        <div className="pointer-events-none absolute inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] flex items-center justify-between">
          <p className="text-lg font-semibold tracking-tight">{greeting}</p>
          <button type="button" onClick={onOpenSettings} aria-label="Account and settings" className={`${ICON} pointer-events-auto -mr-2`}>
            <User className="h-6 w-6" />
          </button>
        </div>
      </ArtworkCarousel>

      <div ref={controlsRef} className="pointer-events-none relative -mt-28 px-5 short:-mt-20">
        <h1 className="line-clamp-2 text-balance text-[2.9rem] short:text-3xl font-bold leading-[0.98] tracking-[-0.05em] [text-shadow:0_1px_18px_rgb(20_18_31/0.6)]">
          {songTitle(track.title)}
        </h1>
        <p className="mt-2 flex items-baseline gap-2 text-[17px] text-white/85">
          <span className="truncate">{track.artist}</span>
          <SourceTag source={track.source} />
        </p>
        {loaded && (
          <div className="pointer-events-auto mt-3">
            <WaveformScrubber
              key={track.id}
              trackId={track.id}
              initialTime={currentTime}
              effectiveDuration={duration || track.duration}
              subscribePlaybackTime={subscribePlaybackTime}
              onSeek={onSeek}
            />
          </div>
        )}
        <div className="pointer-events-auto mt-4 flex items-center gap-1">
          <button
            type="button"
            onClick={onPlayPause}
            disabled={isLoading}
            className="flex h-14 flex-1 items-center justify-center gap-2.5 rounded-[1.75rem] bg-white text-base font-semibold text-zinc-950 transition active:scale-[0.98]"
          >
            {isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current" />
            )}
            {isPlaying ? "Pause" : loaded ? "Keep listening" : "Play again"}
          </button>
          {loaded && (
            <button type="button" onClick={onNext} aria-label="Next track" className={ICON}>
              <SkipForward className="h-7 w-7 fill-current" />
            </button>
          )}
          <button type="button" onClick={onToggleLike} aria-label={isLiked ? "Unlike track" : "Like track"} aria-pressed={isLiked} className={`${ICON} -mr-2`}>
            <Heart className={`h-7 w-7 ${isLiked ? "fill-[#ff6f91] text-[#ff6f91]" : ""}`} />
          </button>
        </div>
      </div>
    </section>
  );
}
