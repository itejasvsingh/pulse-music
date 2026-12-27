"use client";

import { AnimatePresence, motion, Reorder, useDragControls } from "framer-motion";
import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  GripVertical,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Mic2,
  MoreVertical,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  WifiOff,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArtworkCarousel } from "@/components/ArtworkCarousel";
import { SongMenu } from "@/components/SongMenu";
import { WaveformScrubber } from "@/components/WaveformScrubber";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { type EqPresetId } from "@/lib/audio-eq";
import { SourceTag } from "@/components/SourceTag";
import { formatDuration, songTitle } from "@/lib/format";
import { PULSE_SPRING } from "@/lib/motion";
import { findActiveLyricIndex, parseLrc, type LyricsPayload } from "@/lib/lyrics";
import { fetchTrackLyrics, fetchTranslatedLyricsLines } from "@/lib/offline";
import type { RepeatMode, Track } from "@/lib/types";

export type SleepTimerState = { mode: "minutes"; endsAt: number } | { mode: "end_of_track" } | null;

interface NowPlayingSheetProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  isOfflinePlayback: boolean;
  currentTime: number;
  subscribePlaybackTime?: (listener: (time: number) => void) => () => void;
  duration: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isDownloaded: boolean;
  downloadProgress?: number;
  queue: Track[];
  queueIndex: number;
  playbackRate: number;
  sleepTimer: SleepTimerState;
  autoPlayRadio: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onPrev: () => void;
  /** Always the previous song, where the button first restarts the current one. */
  onSwipePrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onDeleteDownload?: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  containingPlaylists?: Array<{ id: string | number; name: string }>;
  onRemoveFromPlaylist?: (playlistId: string | number, track: Track) => void;
  onCyclePlaybackRate: () => void;
  onSetSleepTimer: (choice: { mode: "minutes"; minutes: number } | { mode: "end_of_track" } | null) => void;
  onToggleAutoPlayRadio: () => void;
  onSelectQueueIndex: (index: number) => void;
  onReorderQueue?: (nextQueue: Track[]) => void;
  onRemoveFromQueue?: (index: number) => void;
  eqPreset?: EqPresetId;
  onChangeEqPreset?: (preset: EqPresetId) => void;
  onNavigateToArtist?: (artist: string) => void;
  onNavigateToAlbum?: (album: string) => void;
  onNavigateToOrigin?: () => void;
  onOpenShareCard?: (track: Track, lyricsLines?: string[]) => void;
  /** Where the song was started from, for "Playing from". */
  originLabel: string;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  view?: "player" | "queue" | "lyrics";
  onViewChange?: (view: "player" | "queue" | "lyrics") => void;
}

interface SyncedLyricsListProps {
  syncedLines: Array<{ time: number; text: string }>;
  translatedLines?: string[] | null;
  showTranslation?: boolean;
  initialTime: number;
  subscribePlaybackTime?: (listener: (time: number) => void) => () => void;
  onSeek: (time: number) => void;
}

function SyncedLyricsList({
  syncedLines,
  translatedLines,
  showTranslation = false,
  initialTime,
  subscribePlaybackTime,
  onSeek,
}: SyncedLyricsListProps) {
  const [time, setTime] = useState(initialTime);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime(setTime);
  }, [subscribePlaybackTime]);

  const activeLyricIdx = useMemo(() => findActiveLyricIndex(syncedLines, time), [syncedLines, time]);

  useEffect(() => {
    if (activeLyricIdx >= 0 && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeLyricIdx]);

  return (
    <div className="space-y-2 py-[22vh]">
      {syncedLines.map((line, i) => {
        const isActive = i === activeLyricIdx;
        const translated =
          showTranslation && translatedLines && translatedLines[i] ? translatedLines[i] : null;
        return (
          <button
            key={`${line.time}-${i}`}
            ref={isActive ? activeLyricRef : undefined}
            type="button"
            onClick={() => onSeek(line.time)}
            className={`block w-full py-1.5 text-left text-[1.7rem] font-bold leading-[1.18] tracking-[-0.035em] transition-colors duration-300 ${
              isActive ? "text-white" : "text-white/40 hover:text-white/70"
            }`}
          >
            <span>{line.text}</span>
            {translated && translated.toLowerCase() !== line.text.toLowerCase() && (
              <span
                className={`mt-1 block text-base font-medium leading-snug tracking-normal ${
                  isActive ? "text-[#cfc4ff]" : "text-white/40"
                }`}
              >
                {translated}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function QueueReorderRow({
  item,
  idx,
  active,
  onSelectQueueIndex,
  onRemoveFromQueue,
}: {
  item: Track;
  idx: number;
  active: boolean;
  onSelectQueueIndex: (index: number) => void;
  onRemoveFromQueue?: (index: number) => void;
}) {
  const dragControls = useDragControls();
  const canRemove = Boolean(onRemoveFromQueue) && !active;
  const rowRef = useRef<HTMLDivElement | null>(null);
  const swipe = useRef({ x: 0, y: 0, dx: 0, state: "idle" as "idle" | "undecided" | "swiping" });
  const slide = (dx: number, animate: boolean) => {
    const row = rowRef.current;
    if (!row) return;
    row.style.transition = animate ? "transform 180ms ease-out, opacity 180ms ease-out" : "none";
    row.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : "";
    row.style.opacity = String(1 - Math.min(0.7, -dx / 300));
  };
  const endSwipe = (remove: boolean) => {
    const { state, dx } = swipe.current;
    swipe.current.state = "idle";
    if (state !== "swiping") return;
    slide(0, true);
    if (remove && dx < -96) onRemoveFromQueue?.(idx);
  };
  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={dragControls}
      layout="position"
      transition={{ duration: 0.16, ease: "easeOut" }}
    >
    <div
      ref={rowRef}
      onTouchStart={(e) => {
        const onHandle = (e.target as Element).closest("[data-reorder]");
        const { clientX: x, clientY: y } = e.touches[0];
        swipe.current = { x, y, dx: 0, state: canRemove && !onHandle && e.touches.length === 1 ? "undecided" : "idle" };
      }}
      onTouchMove={(e) => {
        const s = swipe.current;
        if (s.state === "idle") return;
        const dx = e.touches[0].clientX - s.x;
        const dy = Math.abs(e.touches[0].clientY - s.y);
        if (s.state === "undecided") {
          if (dy > 10 || dx > 10) s.state = "idle";
          else if (dx < -10 && -dx > dy * 1.2) s.state = "swiping";
          if (s.state !== "swiping") return;
        }
        s.dx = Math.min(0, dx);
        slide(s.dx, false);
      }}
      onTouchEnd={() => endSwipe(true)}
      onTouchCancel={() => endSwipe(false)}
      className={`flex w-full touch-pan-y items-center gap-2 rounded-2xl p-2 text-left transition-colors ${
        active ? "bg-white/14" : "hover:bg-white/8"
      }`}
    >
      <button
        type="button"
        data-reorder
        aria-label={`Reorder ${item.title}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          dragControls.start(e);
        }}
        className="flex h-11 w-8 shrink-0 touch-none items-center justify-center rounded-lg text-white/60 cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onSelectQueueIndex(idx)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/10">
          {item.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image} alt={item.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500 dark:text-zinc-400">
              <Music2 className="h-4 w-4" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold tracking-tight text-white">{item.title}</p>
          <p className="truncate text-[13px] text-white/70">{item.artist}</p>
        </div>
        <span className="text-[13px] tabular-nums text-white/70">{formatDuration(item.duration)}</span>
      </button>
      {onRemoveFromQueue && !active && (
        <button
          type="button"
          onClick={() => onRemoveFromQueue(idx)}
          aria-label="Remove from queue"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-white/60 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
    </Reorder.Item>
  );
}

export function NowPlayingSheet({
  open,
  track,
  isPlaying,
  isOfflinePlayback,
  currentTime,
  subscribePlaybackTime,
  duration,
  shuffle,
  repeatMode,
  isLiked,
  isDownloaded,
  downloadProgress,
  queue,
  queueIndex,
  sleepTimer,
  autoPlayRadio,
  onClose,
  onTogglePlay,
  onSeek,
  onPrev,
  onSwipePrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onDownload,
  onDeleteDownload,
  onAddToPlaylist,
  containingPlaylists,
  onRemoveFromPlaylist,
  onSetSleepTimer,
  onToggleAutoPlayRadio,
  onSelectQueueIndex,
  onReorderQueue,
  onRemoveFromQueue,
  onNavigateToArtist,
  onNavigateToAlbum,
  onNavigateToOrigin,
  onOpenShareCard,
  originLabel,
  menuOpen,
  onMenuOpenChange,
  view,
  onViewChange,
}: NowPlayingSheetProps) {
  const [internalView, setInternalView] = useState<"player" | "queue" | "lyrics">("player");
  const activeView = view ?? internalView;
  const setActiveView = (
    next:
      | "player"
      | "queue"
      | "lyrics"
      | ((prev: "player" | "queue" | "lyrics") => "player" | "queue" | "lyrics"),
  ) => {
    const resolved = typeof next === "function" ? next(activeView) : next;
    setInternalView(resolved);
    onViewChange?.(resolved);
  };
  const sheetDragControls = useDragControls();
  const draggedRef = useRef(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [translatedState, setTranslatedState] = useState<{
    trackId: string;
    lines: string[] | null;
  }>({ trackId: "", lines: null });
  const [nowMs, setNowMs] = useState<number>(0);
  const liveTimeRef = useRef<number>(currentTime);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    liveTimeRef.current = currentTime;
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((t) => {
      liveTimeRef.current = t;
    });
  }, [currentTime, subscribePlaybackTime]);

  const stopHoldScrub = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  const startHoldScrub = (direction: -1 | 1) => {
    stopHoldScrub();
    holdTriggeredRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      holdTriggeredRef.current = true;
      let ticks = 0;
      const step = () => {
        ticks++;
        const stepSec = ticks > 8 ? 10 : 5;
        const maxDur = effectiveDuration > 0 ? effectiveDuration : 600;
        const next = Math.max(0, Math.min(maxDur, liveTimeRef.current + direction * stepSec));
        liveTimeRef.current = next;
        onSeek(next);
      };
      step();
      holdIntervalRef.current = setInterval(step, 180);
    }, 350);
  };
  const artworkSrc = useOfflineArtworkUrl(track?.id, track?.image, isDownloaded || isOfflinePlayback);
  const [lyricsState, setLyricsState] = useState<{
    trackId: string;
    data: LyricsPayload | null;
  }>({ trackId: "", data: null });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menuOpen) onMenuOpenChange(false);
      else onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, menuOpen, onMenuOpenChange]);

  useEffect(() => {
    if (!open || !sleepTimer || sleepTimer.mode !== "minutes") return;
    const initId = setTimeout(() => setNowMs(Date.now()), 0);
    const id = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => {
      clearTimeout(initId);
      clearInterval(id);
    };
  }, [open, sleepTimer]);

  const trackId = track?.id ?? "";
  useEffect(() => {
    if (!open || activeView !== "lyrics" || !track) return;
    if (lyricsState.trackId === track.id && lyricsState.data) {
      return;
    }
    let cancelled = false;
    fetchTrackLyrics(track)
      .then((data) => {
        if (!cancelled) {
          setLyricsState({ trackId: track.id, data });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyricsState({
            trackId: track.id,
            data: { syncedLyrics: null, plainLyrics: null, instrumental: false },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeView, trackId]); // eslint-disable-line react-hooks/exhaustive-deps

  const syncedLines = useMemo(() => {
    const lrc = lyricsState.data?.syncedLyrics;
    if (!lrc) return [];
    return parseLrc(lrc);
  }, [lyricsState.data]);

  const translatedLines = translatedState.trackId === trackId ? translatedState.lines : null;
  const translating = showTranslation && syncedLines.length > 0 && translatedState.trackId !== trackId;

  useEffect(() => {
    if (!showTranslation || !track || syncedLines.length === 0) return;
    if (translatedState.trackId === track.id) return;
    let cancelled = false;
    void fetchTranslatedLyricsLines(
      track,
      syncedLines.map((l) => l.text),
      "en",
    )
      .then((lines) => {
        if (!cancelled) {
          setTranslatedState({ trackId: track.id, lines });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTranslatedState({ trackId: track.id, lines: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showTranslation, track, syncedLines, translatedState.trackId]);

  const isDownloading = typeof downloadProgress === "number" && downloadProgress < 100;
  const effectiveDuration = track ? (duration > 0 ? duration : track.duration || 0) : 0;

  const sleepLabel =
    sleepTimer === null
      ? null
      : sleepTimer.mode === "end_of_track"
        ? "At end of song"
        : nowMs > 0
          ? `In ${Math.max(1, Math.ceil((sleepTimer.endsAt - nowMs) / 60_000))} min`
          : "On";

  const upNext =
    !shuffle && repeatMode !== "one"
      ? (queue[queueIndex + 1] ?? (repeatMode === "all" ? queue[0] : undefined))
      : undefined;
  const upNextLabel =
    (upNext && songTitle(upNext.title)) ??
    (repeatMode === "one"
      ? "Repeating this song"
      : shuffle
        ? `${queue.length} songs, shuffled`
        : autoPlayRadio
          ? "Similar songs"
          : "End of queue");

  const renderDeck = (currentTrack: Track) => (
    <div className="mx-auto w-full max-w-lg shrink-0 px-6 pb-3 pt-3 landscape:my-auto md:my-auto short:py-1">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-balance text-[1.9rem] short:line-clamp-1 short:text-2xl font-bold leading-[1.04] tracking-[-0.045em]">
            {songTitle(currentTrack.title)}
          </h2>
          <button
            type="button"
            onClick={() => onNavigateToArtist?.(currentTrack.artist)}
            className="flex max-w-full items-baseline gap-2 py-1.5 text-left text-[17px] short:py-0.5 short:text-base text-white/80"
          >
            <span className="truncate">{currentTrack.artist}</span>
            <SourceTag source={currentTrack.source} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onToggleLike(currentTrack)}
          aria-label="Toggle like"
          aria-pressed={isLiked}
          className={`-mr-3 shrink-0 flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95`}
        >
          <Heart className={`h-7 w-7 ${isLiked ? "fill-[#ff6f91] text-[#ff6f91]" : ""}`} />
        </button>
      </div>

      <div className="mt-1">
        <WaveformScrubber
          key={currentTrack.id}
          trackId={currentTrack.id}
          initialTime={currentTime}
          effectiveDuration={effectiveDuration}
          subscribePlaybackTime={subscribePlaybackTime}
          onSeek={onSeek}
        />
      </div>

      <div className="-mx-3 mt-1 flex items-center justify-between">
        <button
          type="button"
          onClick={onToggleShuffle}
          aria-label="Toggle shuffle"
          aria-pressed={shuffle}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 ${shuffle ? "bg-white/20 text-[#cfc4ff]" : "text-white/80"}`}
        >
          <Shuffle className="h-[22px] w-[22px]" />
        </button>
        <button
          type="button"
          onPointerDown={() => startHoldScrub(-1)}
          onPointerUp={stopHoldScrub}
          onPointerCancel={stopHoldScrub}
          onPointerLeave={stopHoldScrub}
          onClick={() => {
            if (holdTriggeredRef.current) {
              holdTriggeredRef.current = false;
              return;
            }
            onPrev();
          }}
          aria-label="Previous track (hold to rewind)"
          className="flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95"
        >
          <SkipBack className="h-8 w-8 fill-current" />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="flex h-[4.5rem] w-[4.5rem] items-center short:h-14 short:w-14 justify-center rounded-full bg-white text-zinc-950 transition active:scale-95"
        >
          {isPlaying ? (
            <Pause className="h-8 w-8 fill-current" />
          ) : (
            <Play className="h-8 w-8 translate-x-0.5 fill-current" />
          )}
        </button>
        <button
          type="button"
          onPointerDown={() => startHoldScrub(1)}
          onPointerUp={stopHoldScrub}
          onPointerCancel={stopHoldScrub}
          onPointerLeave={stopHoldScrub}
          onClick={() => {
            if (holdTriggeredRef.current) {
              holdTriggeredRef.current = false;
              return;
            }
            onNext();
          }}
          aria-label="Next track (hold to fast-forward)"
          className="flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95"
        >
          <SkipForward className="h-8 w-8 fill-current" />
        </button>
        <button
          type="button"
          onClick={onCycleRepeat}
          aria-label={`Repeat mode: ${repeatMode}`}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 ${repeatMode !== "off" ? "bg-white/20 text-[#cfc4ff]" : "text-white/80"}`}
        >
          {repeatMode === "one" ? (
            <Repeat1 className="h-[22px] w-[22px]" />
          ) : (
            <Repeat className="h-[22px] w-[22px]" />
          )}
        </button>
      </div>

      <div className="-mx-3 mt-4 grid short:mt-1 grid-cols-[auto_minmax(0,1fr)_auto] gap-2">
        <button
          type="button"
          onClick={() => setActiveView((prev) => (prev === "lyrics" ? "player" : "lyrics"))}
          aria-label="Toggle lyrics"
          aria-pressed={activeView === "lyrics"}
          className={`flex h-14 short:h-12 items-center gap-2 rounded-[1.25rem] px-4 text-[15px] font-semibold transition active:scale-95 ${
            activeView === "lyrics" ? "bg-white text-zinc-950" : "bg-white/12"
          }`}
        >
          <Mic2 className="h-5 w-5" />
          Lyrics
        </button>
        <button
          type="button"
          onClick={() => setActiveView((prev) => (prev === "queue" ? "player" : "queue"))}
          aria-label={`Toggle queue. Up next: ${upNextLabel}`}
          aria-pressed={activeView === "queue"}
          className={`flex h-14 short:h-12 items-center gap-2.5 rounded-[1.25rem] px-2 text-left transition active:scale-[0.98] ${
            activeView === "queue" ? "bg-white text-zinc-950" : "bg-white/12"
          }`}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/12">
            {upNext?.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={upNext.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <ListMusic className="h-5 w-5" />
            )}
          </span>
          <span className="min-w-0">
            <span className={`block text-xs ${activeView === "queue" ? "text-zinc-600" : "text-white/75"}`}>
              Up next
            </span>
            <span className="block truncate text-[15px] font-semibold tracking-tight">{upNextLabel}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => onDownload(currentTrack)}
          disabled={isDownloading || isDownloaded}
          aria-label={isDownloaded ? "Saved offline" : isDownloading ? "Downloading" : "Download offline"}
          className="flex h-14 short:h-12 w-14 items-center justify-center rounded-[1.25rem] bg-white/12 transition active:scale-95"
        >
          {isDownloading ? (
            <Loader2 className="h-[22px] w-[22px] animate-spin" />
          ) : isDownloaded ? (
            <CheckCircle2 className="h-[22px] w-[22px] text-emerald-300" />
          ) : (
            <ArrowDownToLine className="h-[22px] w-[22px]" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {open && track && (
        <motion.div
          key="now-playing-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Now playing"
          initial={{ y: "100%", opacity: 0.92 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "100%", opacity: 0.92 }}
          transition={PULSE_SPRING}
          drag="y"
          dragDirectionLock
          dragControls={sheetDragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.08, bottom: 0.55 }}
          dragSnapToOrigin
          onPointerDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest("[role='slider'], [data-no-sheet-drag], input, textarea, select, button")) {
              return;
            }
            sheetDragControls.start(e);
          }}
          onDragStart={() => {
            draggedRef.current = true;
          }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 90 || info.velocity.y > 420) {
              onClose();
            } else if (activeView === "player" && info.offset.y < -60 && -info.offset.y > Math.abs(info.offset.x) * 1.5) {
              setActiveView("queue");
            }
          }}
          className="dark fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#14121f] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-white shadow-[var(--shadow-sheet)]"
        >
          {/* The cover's own colours. A tiny blurred image scaled up costs far less than a full-size blur. */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
            {artworkSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={artworkSrc}
                alt=""
                className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 scale-[14] object-cover opacity-75 blur-[5px] saturate-150"
              />
            )}
            <div className="absolute inset-0 bg-[#14121f]/55" />
            <div className="absolute inset-0 bg-linear-to-b from-[#14121f] via-transparent via-25% to-[#14121f]" />
          </div>

          {/* Header: also the handle for dragging the player down */}
          <div
            className="mx-auto flex w-full max-w-2xl shrink-0 cursor-grab touch-none items-center justify-between px-3 pb-1 pt-2 active:cursor-grabbing md:max-w-none"
            onPointerDown={(e) => {
              draggedRef.current = false;
              sheetDragControls.start(e);
            }}
            onClickCapture={(e) => {
              // Letting go after a drag is not a tap on whatever is under the finger
              if (draggedRef.current) e.stopPropagation();
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Collapse player"
              className="flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95"
            >
              <ChevronDown className="h-7 w-7" />
            </button>
            <button type="button" onClick={onNavigateToOrigin} className="min-w-0 px-2 py-1 text-center">
              <span className="flex items-center justify-center gap-1 text-[13px] text-white/75">
                {isOfflinePlayback && <WifiOff className="h-3.5 w-3.5" />}
                {isOfflinePlayback ? "Playing offline from" : "Playing from"}
              </span>
              <span className="block truncate text-[15px] font-semibold tracking-tight">{originLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => onMenuOpenChange(true)}
              aria-label="More options"
              aria-haspopup="dialog"
              className="relative flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95"
            >
              <MoreVertical className="h-6 w-6" />
              {sleepTimer !== null && (
                <span
                  className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#b9a8ff]"
                  aria-label="Sleep timer on"
                  role="img"
                />
              )}
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col landscape:flex-row md:flex-row">
            <div className="flex min-h-0 w-full flex-1 flex-col landscape:w-1/2 md:w-1/2">
              {activeView === "lyrics" ? (
                <>
                  <div className="mx-auto flex w-full max-w-lg justify-end gap-2 px-6 pb-1">
                    {syncedLines.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowTranslation((prev) => !prev)}
                        aria-pressed={showTranslation}
                        className={`inline-flex h-10 items-center gap-1.5 rounded-2xl px-3.5 text-sm font-medium ${
                          showTranslation ? "bg-white text-zinc-950" : "bg-white/12"
                        }`}
                      >
                        {translating ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Languages className="h-4 w-4" />
                        )}
                        Translate
                      </button>
                    )}
                    {onOpenShareCard && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenShareCard(
                            track,
                            syncedLines.slice(0, 4).map((l) => l.text),
                          )
                        }
                        aria-label="Share lyric card"
                        className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-white/12 px-3.5 text-sm font-medium"
                      >
                        <Share2 className="h-4 w-4" />
                        Share
                      </button>
                    )}
                  </div>
                  <div
                    data-no-sheet-drag
                    className="no-scrollbar pulse-fade-y mx-auto min-h-0 w-full max-w-lg flex-1 overflow-y-auto px-6"
                  >
                    {lyricsState.trackId !== track.id ? (
                      <div className="flex flex-col items-center justify-center py-20 gap-2 text-white/75">
                        <Loader2 className="h-6 w-6 animate-spin" />
                        <span className="text-sm">Loading lyrics...</span>
                      </div>
                    ) : syncedLines.length > 0 ? (
                      <SyncedLyricsList
                        syncedLines={syncedLines}
                        translatedLines={translatedLines}
                        showTranslation={showTranslation}
                        initialTime={currentTime}
                        subscribePlaybackTime={subscribePlaybackTime}
                        onSeek={onSeek}
                      />
                    ) : lyricsState.data?.plainLyrics ? (
                      <div className="whitespace-pre-line py-8 text-xl font-semibold leading-relaxed tracking-tight text-white/90">
                        {lyricsState.data.plainLyrics}
                      </div>
                    ) : lyricsState.data?.instrumental ? (
                      <p className="py-16 text-center text-base text-white/75">Instrumental track</p>
                    ) : (
                      <p className="py-16 text-center text-base text-white/75">No lyrics found</p>
                    )}
                  </div>
                </>
              ) : activeView === "queue" ? (
                <div
                  data-no-sheet-drag
                  className="no-scrollbar mx-auto min-h-0 w-full max-w-lg flex-1 overflow-y-auto px-3 pb-2"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 px-3">
                    <h3 className="text-xl font-semibold tracking-tight">Up next</h3>
                    <button
                      type="button"
                      onClick={onToggleAutoPlayRadio}
                      aria-pressed={autoPlayRadio}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-2xl px-3.5 text-sm font-medium ${
                        autoPlayRadio ? "bg-white text-zinc-950" : "bg-white/12"
                      }`}
                    >
                      <Radio className="h-4 w-4" />
                      Similar songs {autoPlayRadio ? "on" : "off"}
                    </button>
                  </div>
                  <Reorder.Group
                    axis="y"
                    values={queue}
                    onReorder={onReorderQueue ?? (() => {})}
                    className="space-y-1.5"
                  >
                    {(() => {
                      const seen = new Map<string, number>();
                      return queue.map((item, idx) => {
                        const count = seen.get(item.id) ?? 0;
                        seen.set(item.id, count + 1);
                        const rowKey = count === 0 ? item.id : `${item.id}__${count}`;
                        return (
                          <QueueReorderRow
                            key={rowKey}
                            item={item}
                            idx={idx}
                            active={idx === queueIndex}
                            onSelectQueueIndex={onSelectQueueIndex}
                            onRemoveFromQueue={onRemoveFromQueue}
                          />
                        );
                      });
                    })()}
                  </Reorder.Group>
                </div>
              ) : (
                <ArtworkCarousel
                  track={track}
                  artworkSrc={artworkSrc}
                  prevTrack={
                    queue.length > 1 ? queue[queueIndex > 0 ? queueIndex - 1 : queue.length - 1] : null
                  }
                  nextTrack={
                    queue.length > 1
                      ? (queue[queueIndex + 1] ?? (shuffle || repeatMode === "all" ? queue[0] : null))
                      : null
                  }
                  onPrev={onSwipePrev}
                  onNext={onNext}
                />
              )}
            </div>
            <div className="flex w-full shrink-0 flex-col landscape:w-1/2 landscape:shrink landscape:overflow-y-auto md:w-1/2 md:shrink md:overflow-y-auto">
              {renderDeck(track)}
            </div>
          </div>

          <AnimatePresence>
            {menuOpen && (
              <SongMenu
                track={track}
                sleepTimer={sleepTimer}
                sleepLabel={sleepLabel}
                playlists={containingPlaylists ?? []}
                onClose={() => onMenuOpenChange(false)}
                onSetSleepTimer={onSetSleepTimer}
                onAddToPlaylist={() => onAddToPlaylist(track)}
                onGoToArtist={onNavigateToArtist && (() => onNavigateToArtist(track.artist))}
                onGoToAlbum={
                  track.album && onNavigateToAlbum ? () => onNavigateToAlbum(track.album) : undefined
                }
                onShare={
                  onOpenShareCard &&
                  (() =>
                    onOpenShareCard(
                      track,
                      syncedLines.slice(0, 4).map((l) => l.text),
                    ))
                }
                onDeleteDownload={
                  isDownloaded && onDeleteDownload ? () => onDeleteDownload(track) : undefined
                }
                onRemoveFromPlaylist={onRemoveFromPlaylist && ((id) => onRemoveFromPlaylist(id, track))}
              />
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
