"use client";

import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  CheckCircle2,
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  MoreVertical,
  Music2,
  RotateCcw,
  Trash2,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import { motion } from "framer-motion";
import { memo, useEffect, useRef, useState, type TouchEvent } from "react";
import { BottomSheet, SheetItem } from "@/components/BottomSheet";
import { Cover } from "@/components/Cover";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { SourceTag } from "@/components/SourceTag";
import { formatDuration, songTitle } from "@/lib/format";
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
  removeLabel?: string;
  enableSwipeLike?: boolean;
  onSwipeLike?: (track: Track) => void;
  onGoToArtist?: (track: Track) => void;
  onGoToAlbum?: (track: Track) => void;
  /** Position in a chart. */
  rank?: number;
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
  removeLabel = "Remove",
  enableSwipeLike = false,
  onSwipeLike,
  onGoToArtist,
  onGoToAlbum,
  rank,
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
  const compactCandidate =
    artworkSrc &&
    !artworkSrc.startsWith("blob:") &&
    !artworkSrc.startsWith("data:")
      ? artworkSrc
          .replace(/-500x500\./i, "-150x150.")
          .replace(/\/(?:maxresdefault|sddefault|hqdefault)\.jpg(\?.*)?$/i, "/mqdefault.jpg$1")
      : artworkSrc;
  const rowArtworkSrc =
    compactCandidate && !failedSrcs.includes(compactCandidate)
      ? compactCandidate
      : artworkSrc;
  const showArtwork = Boolean(rowArtworkSrc);
  const isDownloading =
    typeof downloadProgress === "number" && downloadProgress < 100;
  const menuItem = (
    icon: LucideIcon,
    label: string,
    action: ((track: Track) => void) | undefined,
    danger = false
  ) =>
    action && (
      <SheetItem
        icon={icon}
        label={label}
        danger={danger}
        onSelect={() => {
          setMenuOpen(false);
          action(track);
        }}
      />
    );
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
      data-swipe-queue={onAddToQueue ? "true" : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      className="relative rounded-2xl"
    >
      {onAddToQueue && (
        <div
          ref={queueRevealRef}
          aria-hidden="true"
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
          inert={!deleteArmed}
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
            <div aria-hidden="true" className="pointer-events-none flex h-full w-full items-center justify-center gap-1 bg-rose-500 text-xs font-semibold text-white">
              <Heart className="h-4 w-4 fill-current" />
              Like
            </div>
          )}
        </div>
      )}
      <div
        ref={fgRef}
        className={`relative group flex items-center gap-2.5 sm:gap-3 rounded-2xl px-2 py-1.5 transition-colors bg-background ${
          isActive
            ? "!bg-zinc-200/70 dark:!bg-zinc-800/80"
            : "hover:bg-zinc-100 dark:hover:bg-zinc-900 active:bg-zinc-100 dark:active:bg-zinc-900"
        }`}
      >
      {/* Tap artwork + info to play */}
      <button
        type="button"
        onPointerDown={() => onPointerDown?.(track)}
        onClick={() => onPlay(track)}
        className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3 text-left"
      >
        {rank !== undefined && (
          <span className="w-9 shrink-0 text-3xl font-bold tabular-nums tracking-[-0.07em]">{rank}</span>
        )}
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[0.8rem] bg-zinc-200 dark:bg-zinc-800">
          {showArtwork ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={rowArtworkSrc}
              alt={track.title}
              loading="lazy"
              decoding="async"
              onError={() =>
                setFailedSrcs((prev) =>
                  prev.includes(rowArtworkSrc) ? prev : [...prev, rowArtworkSrc]
                )
              }
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500 dark:text-zinc-400">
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
          <p className="truncate text-base font-semibold tracking-tight text-foreground">{songTitle(track.title)}</p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-zinc-500 dark:text-zinc-400">
            {isDownloaded && (
              <CheckCircle2 role="img" aria-label="Downloaded" className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            )}
            <span className="truncate">
              {isDownloading ? downloadStatus || `Downloading ${Math.round(downloadProgress ?? 0)}%` : track.artist}
            </span>
            {!isDownloading && <SourceTag source={track.source} />}
          </p>
        </div>
      </button>

      <div className="-mr-1.5 flex shrink-0 items-center">
        {isDownloading ? (
          <button
            type="button"
            onClick={() => onCancelDownload?.(track)}
            aria-label={`Downloading ${Math.round(downloadProgress ?? 0)}%, tap to cancel`}
            className={`flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 ${PULSE_PRESS_CLASS}`}
          >
            <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
              <circle
                cx="14"
                cy="14"
                r="11"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 11}
                strokeDashoffset={2 * Math.PI * 11 * (1 - Math.min(99, Math.max(2, downloadProgress ?? 0)) / 100)}
                className="text-[var(--accent-primary)] transition-[stroke-dashoffset] duration-150"
              />
            </svg>
          </button>
        ) : downloadError && !isDownloaded ? (
          <button
            type="button"
            onClick={() => onDownload(track)}
            aria-label="Download failed, tap to try again"
            className={`flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 ${PULSE_PRESS_CLASS}`}
          >
            <RotateCcw className="h-5 w-5 text-rose-500" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? "Unlike track" : "Like track"}
          aria-pressed={isLiked}
          className={`flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 ${PULSE_PRESS_CLASS}`}
        >
          <motion.span
            animate={isLiked ? { scale: [1, 1.28, 1] } : { scale: 1 }}
            transition={PULSE_SNAPPY_SPRING}
            className="inline-flex"
          >
            <Heart className={`h-[22px] w-[22px] ${isLiked ? "fill-rose-500 text-rose-500" : ""}`} />
          </motion.span>
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="More track options"
          aria-haspopup="dialog"
          className={`flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 ${PULSE_PRESS_CLASS}`}
        >
          <MoreVertical className="h-[22px] w-[22px]" />
        </button>
      </div>
      </div>

      <BottomSheet open={menuOpen} onClose={() => setMenuOpen(false)} label={`Options for ${track.title}`}>
        <div className="flex items-center gap-3 px-4 pb-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[0.8rem]">
            <Cover src={rowArtworkSrc} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold tracking-tight">{songTitle(track.title)}</p>
            <p className="truncate text-sm text-zinc-500 dark:text-zinc-400">
              {[
                track.artist,
                track.duration > 0 && formatDuration(track.duration),
                track.source === "saavn" ? "Saavn" : "YouTube",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        {menuItem(ListStart, "Play next", onPlayNext)}
        {menuItem(ListEnd, "Add to queue", onAddToQueue)}
        {menuItem(ListPlus, "Add to playlist", onAddToPlaylist)}
        {isDownloading
          ? menuItem(X, "Cancel download", onCancelDownload)
          : !isDownloaded && menuItem(ArrowDownToLine, "Download", onDownload)}
        {track.artist && menuItem(User, "Go to artist", onGoToArtist)}
        {track.album && track.album !== "YouTube" && menuItem(Disc3, "Go to album", onGoToAlbum)}
        {menuItem(ArrowUp, "Move up", onMoveUp)}
        {menuItem(ArrowDown, "Move down", onMoveDown)}
        {menuItem(Trash2, removeLabel, onRemove, true)}
      </BottomSheet>
    </div>
  );
});
