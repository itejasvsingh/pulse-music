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
  ListPlus,
  Loader2,
  Mic2,
  Moon,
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
import { useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { extractArtworkAccentColor } from "@/lib/artwork-color";
import { type EqPresetId } from "@/lib/audio-eq";
import { formatDuration } from "@/lib/format";
import { PULSE_SPRING } from "@/lib/motion";
import {
  findActiveLyricIndex,
  parseLrc,
  type LyricsPayload,
} from "@/lib/lyrics";
import { fetchTrackLyrics, fetchTranslatedLyricsLines } from "@/lib/offline";
import type { RepeatMode, Track } from "@/lib/types";

export type SleepTimerState =
  | { mode: "minutes"; endsAt: number }
  | { mode: "end_of_track" }
  | null;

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
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onCyclePlaybackRate: () => void;
  onSetSleepTimer: (
    choice: { mode: "minutes"; minutes: number } | { mode: "end_of_track" } | null
  ) => void;
  onToggleAutoPlayRadio: () => void;
  onSelectQueueIndex: (index: number) => void;
  onReorderQueue?: (nextQueue: Track[]) => void;
  onRemoveFromQueue?: (index: number) => void;
  eqPreset?: EqPresetId;
  onChangeEqPreset?: (preset: EqPresetId) => void;
  onNavigateToArtist?: (artist: string) => void;
  onNavigateToAlbum?: (album: string) => void;
  onOpenShareCard?: (track: Track, lyricsLines?: string[]) => void;
  view?: "player" | "queue" | "lyrics";
  onViewChange?: (view: "player" | "queue" | "lyrics") => void;
}

interface NowPlayingScrubberProps {
  initialTime: number;
  effectiveDuration: number;
  subscribePlaybackTime?: (listener: (time: number) => void) => () => void;
  onSeek: (time: number) => void;
}

function NowPlayingScrubber({
  initialTime,
  effectiveDuration,
  subscribePlaybackTime,
  onSeek,
}: NowPlayingScrubberProps) {
  const [time, setTime] = useState(initialTime);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [scrubSpeed, setScrubSpeed] = useState<1 | 0.5 | 0.25>(1);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    lastX: number;
    curTime: number;
    speed: 1 | 0.5 | 0.25;
    rafId: number;
  }>({
    active: false,
    pointerId: null,
    startY: 0,
    lastX: 0,
    curTime: 0,
    speed: 1,
    rafId: 0,
  });

  useEffect(() => {
    if (!subscribePlaybackTime) return;
    return subscribePlaybackTime((nextTime) => {
      if (!dragRef.current.active) {
        setTime(nextTime);
      }
    });
  }, [subscribePlaybackTime]);

  useEffect(() => {
    const d = dragRef.current;
    return () => {
      if (d.rafId) cancelAnimationFrame(d.rafId);
    };
  }, []);

  const displayedTime = isScrubbing ? scrubTime : time;
  const visualDuration = effectiveDuration > 0 ? effectiveDuration : 100;
  const scrubPct = Math.min(100, Math.max(0, (displayedTime / visualDuration) * 100));

  const computeSpeedFromDy = (dyAbs: number): 1 | 0.5 | 0.25 => {
    if (dyAbs >= 80) return 0.25;
    if (dyAbs >= 36) return 0.5;
    return 1;
  };

  const applyVisualPosition = (nextTime: number, speed: 1 | 0.5 | 0.25) => {
    const pct = Math.min(100, Math.max(0, (nextTime / visualDuration) * 100));
    if (fillRef.current) {
      fillRef.current.style.width = `${pct}%`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${pct}%`;
    }
    if (pillRef.current) {
      pillRef.current.style.left = `${pct}%`;
      pillRef.current.textContent =
        speed < 1
          ? `${formatDuration(nextTime)} · ${speed}x Fine`
          : formatDuration(nextTime);
    }
    if (timeLabelRef.current) {
      timeLabelRef.current.textContent = formatDuration(nextTime);
    }
  };

  useEffect(() => {
    if (dragRef.current.active) return;
    const pct = Math.min(100, Math.max(0, (displayedTime / visualDuration) * 100));
    if (fillRef.current) {
      fillRef.current.style.width = `${pct}%`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${pct}%`;
    }
  }, [displayedTime, visualDuration]);

  const scheduleVisualUpdate = (nextTime: number, speed: 1 | 0.5 | 0.25) => {
    if (dragRef.current.rafId) cancelAnimationFrame(dragRef.current.rafId);
    dragRef.current.rafId = requestAnimationFrame(() => {
      applyVisualPosition(nextTime, speed);
    });
  };

  const startScrubAt = (clientX: number, clientY: number, pointerId: number | null) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio =
      rect.width > 0
        ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
        : 0;
    const initialTapTime = ratio * visualDuration;

    dragRef.current = {
      active: true,
      pointerId,
      startY: clientY,
      lastX: clientX,
      curTime: initialTapTime,
      speed: 1,
      rafId: dragRef.current.rafId,
    };
    setScrubSpeed(1);
    setScrubTime(initialTapTime);
    setIsScrubbing(true);
    scheduleVisualUpdate(initialTapTime, 1);
  };

  const moveScrubTo = (clientX: number, clientY: number) => {
    if (!dragRef.current.active) return;
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(120, rect.width);
    const dyAbs = Math.abs(clientY - dragRef.current.startY);
    const speed = computeSpeedFromDy(dyAbs);

    let next: number;
    if (speed === 1) {
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / width));
      next = ratio * visualDuration;
    } else {
      const dx = clientX - dragRef.current.lastX;
      const deltaSec = (dx / width) * visualDuration * speed;
      next = Math.max(0, Math.min(visualDuration, dragRef.current.curTime + deltaSec));
    }
    dragRef.current.curTime = next;
    dragRef.current.lastX = clientX;
    if (dragRef.current.speed !== speed) {
      dragRef.current.speed = speed;
      setScrubSpeed(speed);
    }
    scheduleVisualUpdate(next, speed);
  };

  const finishScrub = () => {
    if (!dragRef.current.active) return;
    const finalTime = dragRef.current.curTime;
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    dragRef.current.speed = 1;
    setScrubTime(finalTime);
    setTime(finalTime);
    setScrubSpeed(1);
    setIsScrubbing(false);
    if (effectiveDuration > 0) {
      onSeek(finalTime);
    }
  };

  useEffect(() => {
    const onWinPointerMove = (e: PointerEvent) => {
      if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
      moveScrubTo(e.clientX, e.clientY);
    };
    const onWinPointerUp = (e: PointerEvent) => {
      if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
      finishScrub();
    };
    const onWinMouseMove = (e: MouseEvent) => {
      if (!dragRef.current.active || dragRef.current.pointerId !== null) return;
      moveScrubTo(e.clientX, e.clientY);
    };
    const onWinMouseUp = () => {
      if (!dragRef.current.active || dragRef.current.pointerId !== null) return;
      finishScrub();
    };
    const onWinTouchMove = (e: globalThis.TouchEvent) => {
      if (!dragRef.current.active || e.touches.length !== 1) return;
      e.preventDefault();
      const t = e.touches[0];
      moveScrubTo(t.clientX, t.clientY);
    };
    const onWinTouchEnd = () => {
      if (!dragRef.current.active) return;
      finishScrub();
    };

    window.addEventListener("pointermove", onWinPointerMove);
    window.addEventListener("pointerup", onWinPointerUp);
    window.addEventListener("pointercancel", onWinPointerUp);
    window.addEventListener("mousemove", onWinMouseMove);
    window.addEventListener("mouseup", onWinMouseUp);
    window.addEventListener("touchmove", onWinTouchMove, { passive: false });
    window.addEventListener("touchend", onWinTouchEnd);
    window.addEventListener("touchcancel", onWinTouchEnd);
    return () => {
      window.removeEventListener("pointermove", onWinPointerMove);
      window.removeEventListener("pointerup", onWinPointerUp);
      window.removeEventListener("pointercancel", onWinPointerUp);
      window.removeEventListener("mousemove", onWinMouseMove);
      window.removeEventListener("mouseup", onWinMouseUp);
      window.removeEventListener("touchmove", onWinTouchMove);
      window.removeEventListener("touchend", onWinTouchEnd);
      window.removeEventListener("touchcancel", onWinTouchEnd);
    };
  });

  return (
    <div
      className="relative space-y-1.5 select-none"
      onPointerDownCapture={(e) => e.stopPropagation()}
      onTouchStartCapture={(e) => e.stopPropagation()}
    >
      {isScrubbing && (
        <div
          ref={pillRef}
          className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-full bg-zinc-900 dark:bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-white dark:text-zinc-900 tabular-nums shadow-md"
          style={{ left: `${scrubPct}%` }}
        >
          {formatDuration(displayedTime)}
          {scrubSpeed < 1 ? ` · ${scrubSpeed}x Fine` : ""}
        </div>
      )}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek audio position"
        aria-valuemin={0}
        aria-valuemax={Math.round(visualDuration)}
        aria-valuenow={Math.round(displayedTime)}
        onKeyDown={(e) => {
          const step = 5;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            onSeek(Math.min(effectiveDuration, time + step));
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            onSeek(Math.max(0, time - step));
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (dragRef.current.active) return;
          try {
            trackRef.current?.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors
          }
          startScrubAt(e.clientX, e.clientY, e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          e.stopPropagation();
          moveScrubTo(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (!dragRef.current.active) return;
          e.stopPropagation();
          finishScrub();
        }}
        onPointerCancel={(e) => {
          if (!dragRef.current.active) return;
          e.stopPropagation();
          finishScrub();
        }}
        onMouseDown={(e) => {
          e.stopPropagation();
          if (dragRef.current.active) return;
          startScrubAt(e.clientX, e.clientY, null);
        }}
        onMouseMove={(e) => {
          if (!dragRef.current.active || dragRef.current.pointerId !== null) return;
          e.stopPropagation();
          moveScrubTo(e.clientX, e.clientY);
        }}
        onMouseUp={(e) => {
          if (!dragRef.current.active || dragRef.current.pointerId !== null) return;
          e.stopPropagation();
          finishScrub();
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          if (dragRef.current.active || e.touches.length !== 1) return;
          const t = e.touches[0];
          startScrubAt(t.clientX, t.clientY, null);
        }}
        onTouchMove={(e) => {
          if (!dragRef.current.active || dragRef.current.pointerId !== null || e.touches.length !== 1) return;
          e.stopPropagation();
          const t = e.touches[0];
          moveScrubTo(t.clientX, t.clientY);
        }}
        onTouchEnd={(e) => {
          if (!dragRef.current.active || dragRef.current.pointerId !== null) return;
          e.stopPropagation();
          finishScrub();
        }}
        className="relative flex h-10 w-full cursor-pointer items-center touch-none"
      >
        <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
          <div
            ref={fillRef}
            className="h-full rounded-full"
            style={{
              background: "var(--accent-gradient)",
            }}
          />
        </div>
        <div
          ref={thumbRef}
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-md transition-transform duration-150 ${
            isScrubbing ? "h-5 w-5 scale-110" : "h-4 w-4"
          }`}
          style={{
            background: "var(--accent-gradient)",
          }}
        />
      </div>
      <div className="flex justify-between text-xs font-medium text-zinc-400 tabular-nums">
        <span ref={timeLabelRef}>{formatDuration(displayedTime)}</span>
        <span>{formatDuration(effectiveDuration)}</span>
      </div>
    </div>
  );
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

  const activeLyricIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, time),
    [syncedLines, time]
  );

  useEffect(() => {
    if (activeLyricIdx >= 0 && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeLyricIdx]);

  return (
    <div className="space-y-3 py-6">
      {syncedLines.map((line, i) => {
        const isActive = i === activeLyricIdx;
        const translated =
          showTranslation && translatedLines && translatedLines[i]
            ? translatedLines[i]
            : null;
        return (
          <button
            key={`${line.time}-${i}`}
            ref={isActive ? activeLyricRef : undefined}
            type="button"
            onClick={() => onSeek(line.time)}
            className={`block w-full text-left rounded-xl px-2 py-1 transition-transform ${
              isActive
                ? "text-lg font-bold text-zinc-950 dark:text-white scale-[1.01]"
                : "text-base font-medium text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
            }`}
          >
            <span>{line.text}</span>
            {translated && translated.toLowerCase() !== line.text.toLowerCase() && (
              <span
                className={`mt-0.5 block text-xs font-normal ${
                  isActive
                    ? "text-cyan-600 dark:text-cyan-400"
                    : "text-zinc-400/80 dark:text-zinc-500/80"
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

function SwipeableQueueRow({
  enabled,
  onSwipeRemove,
  children,
}: {
  enabled: boolean;
  onSwipeRemove?: () => void;
  children: ReactNode;
}) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    dx: number;
    active: boolean;
    rafId: number;
  }>({ startX: 0, startY: 0, dx: 0, active: false, rafId: 0 });

  const scheduleTransform = (dx: number, immediate: boolean) => {
    if (dragRef.current.rafId) cancelAnimationFrame(dragRef.current.rafId);
    dragRef.current.rafId = requestAnimationFrame(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.transition = immediate ? "none" : "transform 180ms ease-out";
      el.style.transform =
        dx !== 0 ? `translate3d(${dx}px, 0, 0)` : "translate3d(0, 0, 0)";
    });
  };

  useEffect(() => {
    const d = dragRef.current;
    return () => {
      if (d.rafId) cancelAnimationFrame(d.rafId);
    };
  }, []);

  return (
    <div
      className="relative overflow-hidden rounded-2xl"
      onTouchStart={(e: TouchEvent<HTMLDivElement>) => {
        if (!enabled || !onSwipeRemove || e.touches.length !== 1) return;
        const t = e.touches[0];
        dragRef.current.startX = t.clientX;
        dragRef.current.startY = t.clientY;
        dragRef.current.dx = 0;
        dragRef.current.active = false;
      }}
      onTouchMove={(e: TouchEvent<HTMLDivElement>) => {
        if (!enabled || !onSwipeRemove || e.touches.length !== 1) return;
        const t = e.touches[0];
        const dx = t.clientX - dragRef.current.startX;
        const dy = t.clientY - dragRef.current.startY;
        if (!dragRef.current.active) {
          if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) return;
          if (dx < -12) dragRef.current.active = true;
          else return;
        }
        const clamped = Math.max(-140, Math.min(0, dx));
        dragRef.current.dx = clamped;
        scheduleTransform(clamped, true);
      }}
      onTouchEnd={() => {
        if (!dragRef.current.active) return;
        const dx = dragRef.current.dx;
        dragRef.current.active = false;
        dragRef.current.dx = 0;
        scheduleTransform(0, false);
        if (dx <= -75 && onSwipeRemove) {
          onSwipeRemove();
        }
      }}
      onTouchCancel={() => {
        if (!dragRef.current.active) return;
        dragRef.current.active = false;
        dragRef.current.dx = 0;
        scheduleTransform(0, false);
      }}
    >
      <div
        ref={innerRef}
        className="w-full"
      >
        {children}
      </div>
    </div>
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
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onDownload,
  onAddToPlaylist,
  onSetSleepTimer,
  onToggleAutoPlayRadio,
  onSelectQueueIndex,
  onReorderQueue,
  onRemoveFromQueue,
  onNavigateToArtist,
  onNavigateToAlbum,
  onOpenShareCard,
  view,
  onViewChange,
}: NowPlayingSheetProps) {
  const [internalView, setInternalView] = useState<"player" | "queue" | "lyrics">(
    "player"
  );
  const activeView = view ?? internalView;
  const setActiveView = (
    next:
      | "player"
      | "queue"
      | "lyrics"
      | ((prev: "player" | "queue" | "lyrics") => "player" | "queue" | "lyrics")
  ) => {
    const resolved = typeof next === "function" ? next(activeView) : next;
    setInternalView(resolved);
    onViewChange?.(resolved);
  };
  const artBoxRef = useRef<HTMLDivElement | null>(null);
  const artDragRef = useRef<{
    startX: number;
    startY: number;
    dx: number;
    active: boolean;
    rafId: number;
  }>({ startX: 0, startY: 0, dx: 0, active: false, rafId: 0 });
  const scheduleArtTransform = (dx: number, immediate: boolean) => {
    if (artDragRef.current.rafId) {
      cancelAnimationFrame(artDragRef.current.rafId);
    }
    artDragRef.current.rafId = requestAnimationFrame(() => {
      const el = artBoxRef.current;
      if (!el) return;
      el.style.transition = immediate ? "none" : "transform 180ms ease-out";
      el.style.transform =
        dx !== 0 ? `translate3d(${dx}px, 0, 0)` : "translate3d(0, 0, 0)";
    });
  };
  useEffect(() => {
    const d = artDragRef.current;
    return () => {
      if (d.rafId) cancelAnimationFrame(d.rafId);
    };
  }, []);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const sheetDragControls = useDragControls();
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
        const next = Math.max(
          0,
          Math.min(maxDur, liveTimeRef.current + direction * stepSec)
        );
        liveTimeRef.current = next;
        onSeek(next);
      };
      step();
      holdIntervalRef.current = setInterval(step, 180);
    }, 350);
  };
  const [artworkColor, setArtworkColor] = useState<string | null>(null);
  const [imgErrorSrc, setImgErrorSrc] = useState<string | null>(null);
  const artworkSrc = useOfflineArtworkUrl(
    track?.id,
    track?.image,
    isDownloaded || isOfflinePlayback
  );
  const showArtwork = Boolean(artworkSrc) && imgErrorSrc !== artworkSrc;
  const [lyricsState, setLyricsState] = useState<{
    trackId: string;
    data: LyricsPayload | null;
  }>({ trackId: "", data: null });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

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

  const translatedLines =
    translatedState.trackId === trackId ? translatedState.lines : null;
  const translating =
    showTranslation &&
    syncedLines.length > 0 &&
    translatedState.trackId !== trackId;

  useEffect(() => {
    if (!showTranslation || !track || syncedLines.length === 0) return;
    if (translatedState.trackId === track.id) return;
    let cancelled = false;
    void fetchTranslatedLyricsLines(
      track,
      syncedLines.map((l) => l.text),
      "en"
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

  const trackImage = track?.image || "";
  useEffect(() => {
    if (!open || !trackImage) return;
    let cancelled = false;
    extractArtworkAccentColor(trackImage).then((color) => {
      if (!cancelled) setArtworkColor(color);
    });
    return () => {
      cancelled = true;
    };
  }, [open, trackImage]);

  const isDownloading =
    typeof downloadProgress === "number" && downloadProgress < 100;
  const effectiveDuration =
    track ? (duration > 0 ? duration : track.duration || 0) : 0;

  const sleepLabel =
    sleepTimer === null
      ? "Sleep"
      : sleepTimer.mode === "end_of_track"
      ? "End"
      : nowMs > 0
      ? `${Math.max(1, Math.ceil((sleepTimer.endsAt - nowMs) / 60_000))}m`
      : "Timer";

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
          dragControls={sheetDragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.08, bottom: 0.55 }}
          dragSnapToOrigin
          onPointerDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (
              target?.closest(
                "[role='slider'], [data-no-sheet-drag], input, textarea, select, button"
              )
            ) {
              return;
            }
            sheetDragControls.start(e);
          }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 110 || info.velocity.y > 500) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
          style={{
            boxShadow: "var(--shadow-sheet)",
            backgroundImage: artworkColor
              ? `radial-gradient(circle at 50% 18%, ${artworkColor}26 0%, transparent 64%)`
              : "radial-gradient(circle at 50% 18%, var(--accent-soft) 0%, transparent 64%)",
          }}
        >
          <div
            className="flex justify-center pt-2 pb-0.5 touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => sheetDragControls.start(e)}
          >
            <div className="h-1 w-10 rounded-full bg-zinc-300/80 dark:bg-zinc-700/80" />
          </div>
      {/* Top Header */}
      <div
        className="flex items-center justify-between px-5 py-3 touch-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          sheetDragControls.start(e);
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse player"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
        >
          <ChevronDown className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center">
          <span className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Now Playing
          </span>
          <div className="mt-0.5 flex items-center gap-1">
            <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
              {track.source === "saavn" ? "via Saavn" : "via YouTube"}
            </span>
            {isOfflinePlayback ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            ) : isDownloaded ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Downloaded
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setActiveView((prev) => (prev === "lyrics" ? "player" : "lyrics"))
            }
            aria-label="Toggle lyrics"
            className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
              activeView === "lyrics"
                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
            }`}
          >
            <Mic2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveView((prev) => (prev === "queue" ? "player" : "queue"))
            }
            aria-label="Toggle queue"
            className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
              activeView === "queue"
                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
            }`}
          >
            <ListMusic className="h-5 w-5" />
          </button>
        </div>
      </div>

      {activeView === "lyrics" ? (
        /* Synced Lyrics View */
        <div className="flex-1 overflow-y-auto px-6 py-4 max-w-lg mx-auto w-full">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-base font-bold text-zinc-900 dark:text-zinc-100">
                {track.title}
              </h3>
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                {track.artist}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {syncedLines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTranslation((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition active:scale-95 ${
                    showTranslation
                      ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                      : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
                  }`}
                >
                  {translating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Languages className="h-3 w-3" />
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
                      syncedLines.slice(0, 4).map((l) => l.text)
                    )
                  }
                  aria-label="Share lyric card"
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 transition active:scale-95"
                >
                  <Share2 className="h-3 w-3" />
                  Card
                </button>
              )}
            </div>
          </div>

          {lyricsState.trackId !== track.id ? (
            <div className="flex flex-col items-center justify-center py-20 gap-2 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="text-xs">Loading lyrics...</span>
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
            <div className="whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300 py-2">
              {lyricsState.data.plainLyrics}
            </div>
          ) : lyricsState.data?.instrumental ? (
            <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Instrumental track
            </p>
          ) : (
            <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No lyrics found
            </p>
          )}
        </div>
      ) : activeView === "queue" ? (
        /* Up Next Queue Drawer */
        <div className="flex-1 overflow-y-auto px-5 py-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              Up Next ({queue.length})
            </h3>
            <button
              type="button"
              onClick={onToggleAutoPlayRadio}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                autoPlayRadio
                  ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              Auto-Play {autoPlayRadio ? "On" : "Off"}
            </button>
          </div>
          {queue.length === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-400">
              Queue is empty.
            </p>
          ) : onReorderQueue ? (
            <Reorder.Group
              axis="y"
              values={queue}
              onReorder={onReorderQueue}
              className="space-y-1.5"
            >
              {queue.map((item, idx) => {
                const active = idx === queueIndex;
                return (
                  <Reorder.Item
                    key={item.id}
                    value={item}
                    className={`flex w-full items-center gap-2 rounded-2xl p-2 text-left transition ${
                      active
                        ? "bg-zinc-100 dark:bg-zinc-800 ring-1 ring-zinc-200 dark:ring-zinc-700"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-900"
                    }`}
                  >
                    <GripVertical className="h-4 w-4 shrink-0 text-zinc-400 cursor-grab active:cursor-grabbing" />
                    <button
                      type="button"
                      onClick={() => onSelectQueueIndex(idx)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800">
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
                            active
                              ? "text-zinc-950 dark:text-white"
                              : "text-zinc-800 dark:text-zinc-200"
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {item.artist}
                        </p>
                      </div>
                      <span className="text-xs text-zinc-400">
                        {formatDuration(item.duration)}
                      </span>
                    </button>
                    {onRemoveFromQueue && !active && (
                      <button
                        type="button"
                        onClick={() => onRemoveFromQueue(idx)}
                        aria-label="Remove from queue"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </Reorder.Item>
                );
              })}
            </Reorder.Group>
          ) : (
            <div className="space-y-1.5">
              {queue.map((item, idx) => {
                const active = idx === queueIndex;
                return (
                  <SwipeableQueueRow
                    key={`${item.id}-${idx}`}
                    enabled={!active && Boolean(onRemoveFromQueue)}
                    onSwipeRemove={
                      onRemoveFromQueue ? () => onRemoveFromQueue(idx) : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => onSelectQueueIndex(idx)}
                      className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition ${
                        active
                          ? "bg-zinc-100 dark:bg-zinc-800 ring-1 ring-zinc-200 dark:ring-zinc-700"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-900"
                      }`}
                    >
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800">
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
                            active
                              ? "text-zinc-950 dark:text-white"
                              : "text-zinc-800 dark:text-zinc-200"
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {item.artist}
                        </p>
                      </div>
                      <span className="text-xs text-zinc-400">
                        {formatDuration(item.duration)}
                      </span>
                    </button>
                  </SwipeableQueueRow>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Main Artwork & Controls */
        <div className="flex flex-1 flex-col justify-between px-6 pb-8 pt-2 max-w-lg mx-auto w-full">
          {/* Album Art (swipe left/right to skip track like Spotify, rAF translate3d) */}
          <div
            className="flex flex-1 items-center justify-center py-4"
            onTouchStart={(e: TouchEvent<HTMLDivElement>) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              artDragRef.current.startX = t.clientX;
              artDragRef.current.startY = t.clientY;
              artDragRef.current.dx = 0;
              artDragRef.current.active = false;
            }}
            onTouchMove={(e: TouchEvent<HTMLDivElement>) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              const dx = t.clientX - artDragRef.current.startX;
              const dy = t.clientY - artDragRef.current.startY;
              if (!artDragRef.current.active && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                artDragRef.current.active = true;
              }
              if (artDragRef.current.active) {
                const clamped = Math.max(-110, Math.min(110, dx));
                artDragRef.current.dx = clamped;
                scheduleArtTransform(clamped, true);
              }
            }}
            onTouchEnd={() => {
              const { active, dx } = artDragRef.current;
              artDragRef.current.active = false;
              artDragRef.current.dx = 0;
              if (active) {
                scheduleArtTransform(0, false);
                if (dx <= -50) onNext();
                else if (dx >= 50) onPrev();
              }
            }}
            onTouchCancel={() => {
              if (!artDragRef.current.active) return;
              artDragRef.current.active = false;
              artDragRef.current.dx = 0;
              scheduleArtTransform(0, false);
            }}
          >
            <motion.div
              ref={artBoxRef}
              layoutId="pulse-player-artwork"
              transition={PULSE_SPRING}
              className="aspect-square w-full max-w-[340px] overflow-hidden rounded-3xl bg-zinc-100 dark:bg-zinc-900 shadow-xl ring-1 ring-zinc-200/80 dark:ring-zinc-800"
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
                <div className="flex h-full w-full items-center justify-center text-zinc-300 dark:text-zinc-600">
                  <Music2 className="h-20 w-20" />
                </div>
              )}
            </motion.div>
          </div>

          <div className="space-y-5">
            {/* Title, Artist & Quick Actions */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {track.title}
                </h2>
                <div className="mt-0.5 flex items-center gap-1.5 text-sm text-zinc-500 dark:text-zinc-400 truncate">
                  {onNavigateToArtist ? (
                    <button
                      type="button"
                      onClick={() => onNavigateToArtist(track.artist)}
                      className="truncate hover:underline hover:text-zinc-800 dark:hover:text-zinc-200 text-left"
                    >
                      {track.artist}
                    </button>
                  ) : (
                    <span className="truncate">{track.artist}</span>
                  )}
                  {track.album && (
                    <>
                      <span className="shrink-0 opacity-60">·</span>
                      {onNavigateToAlbum ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToAlbum(track.album)}
                          className="truncate hover:underline hover:text-zinc-800 dark:hover:text-zinc-200 text-left"
                        >
                          {track.album}
                        </button>
                      ) : (
                        <span className="truncate">{track.album}</span>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDownload(track)}
                  disabled={isDownloading || isDownloaded}
                  aria-label="Download offline"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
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
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
                >
                  <Heart
                    className={`h-5 w-5 ${
                      isLiked
                        ? "fill-rose-500 text-rose-500"
                        : "text-zinc-600 dark:text-zinc-300"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Compact Action Row: Add to Playlist, Share, Sleep Timer */}
            <div className="relative flex flex-wrap items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => onAddToPlaylist(track)}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
              >
                <ListPlus className="h-3.5 w-3.5" />
                Playlist
              </button>

              {onOpenShareCard && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenShareCard(
                      track,
                      syncedLines.slice(0, 4).map((l) => l.text)
                    )
                  }
                  aria-label="Share card"
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setSleepMenuOpen((prev) => !prev)}
                aria-label="Sleep timer"
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  sleepTimer !== null
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                    : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                {sleepLabel}
              </button>

              {sleepMenuOpen && (
                <div className="absolute right-0 bottom-10 z-20 flex items-center gap-1 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-1.5 shadow-lg">
                  {[
                    { label: "Off", val: null },
                    { label: "15m", val: { mode: "minutes" as const, minutes: 15 } },
                    { label: "30m", val: { mode: "minutes" as const, minutes: 30 } },
                    { label: "End of track", val: { mode: "end_of_track" as const } },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        onSetSleepTimer(opt.val);
                        setSleepMenuOpen(false);
                      }}
                      className="rounded-xl px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Seek Slider with isolated time updates */}
            <NowPlayingScrubber
              initialTime={currentTime}
              effectiveDuration={effectiveDuration}
              subscribePlaybackTime={subscribePlaybackTime}
              onSeek={onSeek}
            />

            {/* Transport Controls */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Toggle shuffle"
                className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                  shuffle
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                }`}
              >
                <Shuffle className="h-5 w-5" />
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
                className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95"
              >
                <SkipBack className="h-7 w-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="pulse-accent-btn flex h-16 w-16 items-center justify-center rounded-full transition active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" />
                ) : (
                  <Play className="h-7 w-7 fill-current translate-x-0.5" />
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
                className="flex h-12 w-12 items-center justify-center rounded-full text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95"
              >
                <SkipForward className="h-7 w-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                  repeatMode !== "off"
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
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
        </motion.div>
      )}
    </AnimatePresence>
  );
}
