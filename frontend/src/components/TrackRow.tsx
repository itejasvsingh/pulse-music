"use client";

import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  CheckCircle2,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  MoreVertical,
  Music2,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { motion } from "framer-motion";
import { memo, useEffect, useRef, useState, type TouchEvent } from "react";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { formatDuration } from "@/lib/format";
import { PULSE_PRESS_CLASS, PULSE_SNAPPY_SPRING } from "@/lib/motion";
import type { Track } from "@/lib/types";

interface TrackRowProps {
  track: Track;
  isActive: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isDownloaded: boolean;
  downloadProgress?: number; // 0..100 when downloading
  downloadStatus?: string;
  downloadError?: boolean;
  onPlay: (track: Track) => void;
  onPointerDown?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToQueue?: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload?: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove?: (track: Track) => void;
  enableSwipeLike?: boolean;
  onSwipeLike?: (track: Track) => void;
  onGoToArtist?: (track: Track) => void;
  onGoToAlbum?: (track: Track) => void;
}

export const TrackRow = memo(function TrackRow({
  track,
  isActive,
  isPlaying,
  isLiked,
  isDownloaded,
  downloadProgress,
  downloadStatus,
  downloadError,
  onPlay,
  onPointerDown,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
  onMoveUp,
  onMoveDown,
  onRemove,
  enableSwipeLike = false,
  onSwipeLike,
  onGoToArtist,
  onGoToAlbum,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<HTMLDivElement | null>(null);
  const queueRevealRef = useRef<HTMLDivElement | null>(null);
  const rightRevealRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    base: number;
    dx: number;
    swiping: boolean;
    rafId: number;
    longPressId: ReturnType<typeof setTimeout> | null;
    ignoreHorizontal: boolean;
  }>({
    startX: 0,
    startY: 0,
    base: 0,
    dx: 0,
    swiping: false,
    rafId: 0,
    longPressId: null,
    ignoreHorizontal: false,
  });
  const [failedSrcs, setFailedSrcs] = useState<string[]>([]);
  const rawArtworkSrc = useOfflineArtworkUrl(track.id, track.image, isDownloaded);
  const youtubeFallbackSrc =
    track.source === "youtube" && track.id
      ? `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`
      : "";
  const artworkSrc =
    rawArtworkSrc && !failedSrcs.includes(rawArtworkSrc)
      ? rawArtworkSrc
      : youtubeFallbackSrc && !failedSrcs.includes(youtubeFallbackSrc)
        ? youtubeFallbackSrc
        : "";
  const showArtwork = Boolean(artworkSrc);
  const isDownloading =
    typeof downloadProgress === "number" && downloadProgress < 100;
  const canSwipeLeft = Boolean(onRemove) || enableSwipeLike;

  const cancelLongPress = () => {
    if (dragRef.current.longPressId !== null) {
      clearTimeout(dragRef.current.longPressId);
      dragRef.current.longPressId = null;
    }
  };

  const applySwipeTransform = (x: number, immediate: boolean) => {
    if (dragRef.current.rafId) cancelAnimationFrame(dragRef.current.rafId);
    dragRef.current.rafId = requestAnimationFrame(() => {
      if (wrapRef.current) {
        wrapRef.current.style.overflow = x !== 0 ? "hidden" : "";
      }
      if (queueRevealRef.current) {
        queueRevealRef.current.style.opacity = x > 0 ? "1" : "0";
      }
      if (rightRevealRef.current) {
        rightRevealRef.current.style.opacity = x < 0 ? "1" : "0";
      }
      if (fgRef.current) {
        fgRef.current.style.transition = immediate
          ? "none"
          : "transform 180ms ease-out";
        fgRef.current.style.transform =
          x !== 0 ? `translate3d(${x}px, 0, 0)` : "translate3d(0, 0, 0)";
      }
    });
  };

  useEffect(() => {
    const d = dragRef.current;
    return () => {
      if (d.rafId) cancelAnimationFrame(d.rafId);
      if (d.longPressId !== null) clearTimeout(d.longPressId);
    };
  }, []);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (menuOpen || e.touches.length !== 1) return;
    const t = e.touches[0];
    const edgeTouch =
      t.clientX <= 44 ||
      (typeof window !== "undefined" && t.clientX >= window.innerWidth - 44);
    dragRef.current.startX = t.clientX;
    dragRef.current.startY = t.clientY;
    dragRef.current.base = deleteArmed ? -84 : 0;
    dragRef.current.dx = dragRef.current.base;
    dragRef.current.swiping = false;
    dragRef.current.ignoreHorizontal = edgeTouch || (!canSwipeLeft && !onAddToQueue);

    cancelLongPress();
    if (!edgeTouch) {
      dragRef.current.longPressId = setTimeout(() => {
        dragRef.current.longPressId = null;
        if (!dragRef.current.swiping) {
          setMenuOpen(true);
        }
      }, 450);
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - dragRef.current.startX;
    const dy = t.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      cancelLongPress();
    }
    if (dragRef.current.ignoreHorizontal) return;

    if (!dragRef.current.swiping) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        dragRef.current.ignoreHorizontal = true;
        return;
      }
      if (
        (canSwipeLeft && dx < -10) ||
        (onAddToQueue && dx > 10) ||
        (dragRef.current.base < 0 && dx > 10)
      ) {
        dragRef.current.swiping = true;
      } else {
        return;
      }
    }
    const minX = onRemove ? -140 : enableSwipeLike ? -96 : 0;
    const maxX = onAddToQueue && dragRef.current.base === 0 ? 96 : 0;
    const next = Math.max(minX, Math.min(maxX, dragRef.current.base + dx));
    dragRef.current.dx = next;
    applySwipeTransform(next, true);
  };

  const handleTouchEnd = () => {
    cancelLongPress();
    if (!dragRef.current.swiping) return;
    dragRef.current.swiping = false;
    const finalX = dragRef.current.dx;

    if (finalX >= 56 && onAddToQueue) {
      dragRef.current.dx = 0;
      applySwipeTransform(0, false);
      setDeleteArmed(false);
      onAddToQueue(track);
      return;
    }
    if (onRemove) {
      if (finalX <= -120) {
        dragRef.current.dx = 0;
        applySwipeTransform(0, false);
        setDeleteArmed(false);
        onRemove(track);
        return;
      }
      const armed = finalX <= -48;
      dragRef.current.dx = armed ? -84 : 0;
      applySwipeTransform(armed ? -84 : 0, false);
      setDeleteArmed(armed);
      return;
    }
    if (enableSwipeLike && finalX <= -56) {
      dragRef.current.dx = 0;
      applySwipeTransform(0, false);
      if (onSwipeLike) {
        onSwipeLike(track);
      } else {
        onToggleLike(track);
      }
      return;
    }
    dragRef.current.dx = 0;
    applySwipeTransform(0, false);
    setDeleteArmed(false);
  };

  const handleTouchCancel = () => {
    cancelLongPress();
    if (!dragRef.current.swiping) return;
    dragRef.current.swiping = false;
    dragRef.current.dx = 0;
    applySwipeTransform(0, false);
    setDeleteArmed(false);
  };

  return (
    <div
      ref={wrapRef}
      data-menu-open={menuOpen ? "true" : undefined}
      data-swipe-queue={onAddToQueue ? "true" : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      className={`relative rounded-2xl ${menuOpen ? "z-40" : ""}`}
    >
      {onAddToQueue && (
        <div
          ref={queueRevealRef}
          style={{ opacity: 0 }}
          className="pointer-events-none absolute inset-y-0 left-0 flex w-[96px] items-center justify-center gap-1 bg-emerald-600 text-xs font-semibold text-white"
        >
          <ListEnd className="h-4 w-4" />
          Queue
        </div>
      )}
      {canSwipeLeft && (
        <div
          ref={rightRevealRef}
          style={{ opacity: deleteArmed ? 1 : 0 }}
          className="absolute inset-y-0 right-0 flex w-[84px] items-center justify-center"
        >
          {onRemove ? (
            <button
              type="button"
              onClick={() => {
                dragRef.current.dx = 0;
                applySwipeTransform(0, false);
                setDeleteArmed(false);
                onRemove(track);
              }}
              className="flex h-full w-full items-center justify-center gap-1 bg-rose-600 text-xs font-semibold text-white active:bg-rose-700"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          ) : (
            <div className="pointer-events-none flex h-full w-full items-center justify-center gap-1 bg-rose-500 text-xs font-semibold text-white">
              <Heart className="h-4 w-4 fill-current" />
              Like
            </div>
          )}
        </div>
      )}
      <div
        ref={fgRef}
        className={`relative group flex items-center gap-2.5 sm:gap-3 rounded-2xl px-2 py-2 sm:px-2.5 transition-colors bg-white dark:bg-zinc-950 ${
          isActive
            ? "!bg-[var(--accent-soft)] ring-1 ring-cyan-500/30"
            : "hover:bg-zinc-50 dark:hover:bg-zinc-900 active:bg-zinc-100 dark:active:bg-zinc-800"
        }`}
      >
      {/* Tap artwork + info to play */}
      <button
        type="button"
        onPointerDown={() => onPointerDown?.(track)}
        onClick={() => onPlay(track)}
        className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3 text-left"
      >
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800">
          {showArtwork ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={artworkSrc}
              alt={track.title}
              onError={() =>
                setFailedSrcs((prev) =>
                  prev.includes(artworkSrc) ? prev : [...prev, artworkSrc]
                )
              }
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-400">
              <Music2 className="h-5 w-5" />
            </div>
          )}
          {isActive && isPlaying && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/35">
              <div className="flex items-end gap-0.5 h-3.5">
                <span className="w-0.5 bg-[var(--accent-primary)] animate-pulse h-3" />
                <span className="w-0.5 bg-white animate-pulse h-2" />
                <span className="w-0.5 bg-[var(--accent-secondary)] animate-pulse h-3.5" />
              </div>
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p
              className={`truncate text-sm font-medium ${
                isActive
                  ? "text-zinc-950 dark:text-white"
                  : "text-zinc-900 dark:text-zinc-100"
              }`}
            >
              {track.title}
            </p>
            <span
              className={`hidden sm:inline-flex shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${
                track.source === "saavn"
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60"
                  : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60"
              }`}
            >
              {track.source === "saavn" ? "via Saavn" : "via YouTube"}
            </span>
            {isDownloaded && (
              <span className="hidden sm:inline-flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Downloaded
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="min-w-0 truncate">
              {isDownloading && downloadStatus ? downloadStatus : track.artist}
            </span>
            {!(isDownloading && downloadStatus) && (
              <span className="shrink-0 text-zinc-400 dark:text-zinc-500">
                {track.duration > 0 ? `· ${formatDuration(track.duration)} ` : ""}
                <span className="sm:hidden">
                  · {track.source === "saavn" ? "Saavn" : "YT"}
                </span>
              </span>
            )}
          </div>
        </div>
      </button>

      {/* Action buttons */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? "Unlike track" : "Like track"}
          className={`flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 ${PULSE_PRESS_CLASS}`}
        >
          <motion.span
            animate={isLiked ? { scale: [1, 1.28, 1] } : { scale: 1 }}
            transition={PULSE_SNAPPY_SPRING}
            className="inline-flex"
          >
            <Heart
              className={`h-4 w-4 ${
                isLiked ? "fill-rose-500 text-rose-500" : "text-zinc-400"
              }`}
            />
          </motion.span>
        </button>

        <button
          type="button"
          onClick={() => onAddToPlaylist(track)}
          aria-label="Add to playlist"
          className={`hidden sm:flex h-10 w-10 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200 ${PULSE_PRESS_CLASS}`}
        >
          <ListPlus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (isDownloading) {
              onCancelDownload?.(track);
            } else {
              onDownload(track);
            }
          }}
          disabled={isDownloaded}
          aria-label={
            isDownloaded
              ? "Saved offline"
              : isDownloading
              ? downloadStatus
                ? `${downloadStatus}, tap to cancel`
                : `Downloading ${downloadProgress ?? 0}%, tap to cancel`
              : downloadError
              ? "Retry download"
              : "Download offline"
          }
          title={
            isDownloading
              ? downloadStatus
                ? `${downloadStatus} (tap to cancel)`
                : `${downloadProgress ?? 0}% (tap to cancel)`
              : downloadError
              ? "Download failed — tap to retry"
              : undefined
          }
          className={`relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full hover:bg-zinc-200/60 dark:hover:bg-zinc-800 disabled:opacity-90 ${PULSE_PRESS_CLASS}`}
        >
          {isDownloading ? (
            <span className="relative flex h-7 w-7 items-center justify-center">
              <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
                <circle
                  cx="14"
                  cy="14"
                  r="11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.25"
                  className="text-zinc-200 dark:text-zinc-700"
                />
                <circle
                  cx="14"
                  cy="14"
                  r="11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 11}
                  strokeDashoffset={
                    2 * Math.PI * 11 * (1 - Math.min(99, Math.max(2, downloadProgress ?? 0)) / 100)
                  }
                  className="text-[var(--accent-primary)] transition-[stroke-dashoffset] duration-150"
                />
              </svg>
              <span className="absolute text-[8px] font-bold tabular-nums text-zinc-800 dark:text-zinc-100">
                {Math.round(downloadProgress ?? 0)}%
              </span>
            </span>
          ) : isDownloaded ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : downloadError ? (
            <RotateCcw className="h-4 w-4 text-rose-500" />
          ) : (
            <ArrowDownToLine className="h-4 w-4 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200" />
          )}
        </button>

        <div className={`relative ${onPlayNext || onAddToQueue ? "" : "sm:hidden"}`}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="More track options"
            className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200 ${PULSE_PRESS_CLASS}`}
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 top-full z-50 mt-1 w-48 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-1 shadow-xl">
                {onPlayNext && (
                  <button
                    type="button"
                    onClick={() => {
                      onPlayNext(track);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <ListStart className="h-3.5 w-3.5" />
                    Play next
                  </button>
                )}
                {onAddToQueue && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddToQueue(track);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <ListEnd className="h-3.5 w-3.5" />
                    Add to queue
                  </button>
                )}
                {onGoToArtist && (
                  <button
                    type="button"
                    onClick={() => {
                      onGoToArtist(track);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <Music2 className="h-3.5 w-3.5" />
                    Go to artist
                  </button>
                )}
                {onGoToAlbum && (
                  <button
                    type="button"
                    onClick={() => {
                      onGoToAlbum(track);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <Music2 className="h-3.5 w-3.5" />
                    Go to album
                  </button>
                )}
                {!isDownloaded && !isDownloading && (
                  <button
                    type="button"
                    onClick={() => {
                      onDownload(track);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onAddToPlaylist(track);
                    setMenuOpen(false);
                  }}
                  className="flex sm:hidden w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <ListPlus className="h-3.5 w-3.5" />
                  Add to playlist
                </button>
                {onMoveUp && (
                  <button
                    type="button"
                    onClick={() => {
                      onMoveUp();
                      setMenuOpen(false);
                    }}
                    className="flex sm:hidden w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                    Move up
                  </button>
                )}
                {onMoveDown && (
                  <button
                    type="button"
                    onClick={() => {
                      onMoveDown();
                      setMenuOpen(false);
                    }}
                    className="flex sm:hidden w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                    Move down
                  </button>
                )}
                {onRemove && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemove(track);
                      setMenuOpen(false);
                    }}
                    className="flex sm:hidden w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {onMoveUp && (
          <button
            type="button"
            onClick={onMoveUp}
            aria-label="Move track up"
            className={`hidden sm:flex h-11 w-11 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200 ${PULSE_PRESS_CLASS}`}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        )}

        {onMoveDown && (
          <button
            type="button"
            onClick={onMoveDown}
            aria-label="Move track down"
            className={`hidden sm:flex h-11 w-11 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200 ${PULSE_PRESS_CLASS}`}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      </div>
    </div>
  );
});
