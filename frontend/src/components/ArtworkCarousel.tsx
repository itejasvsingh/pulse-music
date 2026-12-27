"use client";

import { Music2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type PointerEvent, type ReactNode, type TouchEvent } from "react";
import { useCover } from "@/hooks/useOfflineArtwork";
import type { Track } from "@/lib/types";

interface ArtworkCarouselProps {
  track: Track;
  artworkSrc: string;
  prevTrack: Track | null;
  nextTrack: Track | null;
  onPrev: () => void;
  onNext: () => void;
  /** The finger went down or up instead of sideways. Without this, only sideways does anything. */
  onVerticalDrag?: (event: PointerEvent<HTMLDivElement>) => void;
  /** Draws a cover some other way than the player's framed square. */
  renderCover?: (track: Track) => ReactNode;
  /** Size, and which direction the browser may still scroll. */
  className?: string;
  /** Shown over the covers without moving along. */
  children?: ReactNode;
}

function Cover({ src, title }: { src: string; title: string }) {
  const { url, onError } = useCover(src);
  return (
    <div className="grid h-full w-full place-items-center px-6 py-3">
      <div className="pulse-fit-box grid h-full w-full place-items-center">
        <div className="pulse-fit-square overflow-hidden rounded-[1.75rem] bg-white/8 shadow-[0_14px_34px_rgb(0_0_0/0.35)]">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={url}
              alt={title}
              draggable={false}
              onError={onError}
              className="pointer-events-none h-full w-full select-none object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/50">
              <Music2 className="h-20 w-20" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The current cover, with the neighbouring ones either side: swipe to change song. */
export function ArtworkCarousel({
  track,
  artworkSrc,
  prevTrack,
  nextTrack,
  onPrev,
  onNext,
  onVerticalDrag,
  renderCover = (song) => <Cover src={song.id === track.id ? artworkSrc : song.image} title={song.id === track.id ? `${song.title} cover` : ""} />,
  className = "min-h-0 flex-1 touch-none",
  children,
}: ArtworkCarouselProps) {
  const slidesRef = useRef<HTMLDivElement | null>(null);
  const finishRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef({ startX: 0, startY: 0, originX: 0, dx: 0, startedAt: 0, direction: "" as "" | "sideways" | "vertical" });

  const cancelFinish = () => {
    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = null;
    finishRef.current = null;
  };

  const moveTo = (dx: number, animate: boolean) => {
    const el = slidesRef.current;
    if (!el) return;
    el.style.transition = animate ? "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    el.style.transform = `translate3d(${dx}px, 0, 0)`;
  };

  // The new song's cover is now the middle one
  useLayoutEffect(() => {
    cancelFinish();
    moveTo(0, false);
  }, [track.id]);

  useEffect(() => cancelFinish, []);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    // A new swipe before the last one has slid away: that song change still counts
    finishRef.current?.();
    cancelFinish();
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    const { clientX, clientY, timeStamp } = e;
    dragRef.current = { startX: clientX, startY: clientY, originX: clientX, dx: 0, startedAt: timeStamp, direction: "" };
  };

  // Decided once per touch, so a slanted swipe never also pulls the player down.
  // Thumbs move in an arc, so sideways wins when it is close.
  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!e.isPrimary || drag.direction || (e.pointerType === "mouse" && e.buttons === 0)) return;
    const dx = Math.abs(e.clientX - drag.startX);
    const dy = Math.abs(e.clientY - drag.startY);
    if (Math.hypot(dx, dy) < 8) return;
    drag.direction = dx > dy * 0.7 ? "sideways" : "vertical";
    drag.originX = e.clientX;
    if (drag.direction === "vertical") onVerticalDrag?.(e);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const { clientX } = e.touches[0];
    const drag = dragRef.current;
    if (drag.direction !== "sideways") return;
    const width = e.currentTarget.clientWidth || 390;
    drag.dx = Math.max(-width, Math.min(width, clientX - drag.originX));
    moveTo(drag.dx, false);
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const { direction, dx, startedAt } = dragRef.current;
    if (direction !== "sideways") return;
    dragRef.current.direction = "vertical"; // done with
    const width = e.currentTarget.clientWidth || 390;
    // A quick flick needn't go as far as a slow drag
    const flick = Math.abs(dx) / Math.max(1, e.timeStamp - startedAt) > 0.35;
    const threshold = flick ? 28 : Math.min(90, width * 0.22);

    const slideAway = (target: number, changeSong: () => void) => {
      cancelFinish();
      const finish = () => {
        cancelFinish();
        changeSong();
        // When the song stays the same after all, its cover has to come back
        fallbackTimerRef.current = setTimeout(() => moveTo(0, true), 700);
      };
      if (Math.abs(dx - target) < 2) {
        finish();
        return;
      }
      finishRef.current = finish;
      moveTo(target, true);
      // transitionend can be skipped, for example when the page is hidden mid-swipe
      fallbackTimerRef.current = setTimeout(finish, 270);
    };

    if (dx <= -threshold && nextTrack) slideAway(-width, onNext);
    else if (dx >= threshold && prevTrack) slideAway(width, onPrev);
    else moveTo(0, true);
  };

  const handleTouchCancel = () => {
    if (dragRef.current.direction !== "sideways") return;
    dragRef.current.direction = "vertical";
    cancelFinish();
    moveTo(0, true);
  };

  return (
    <div
      className={`relative w-full overflow-x-clip ${className}`}
      data-no-sheet-drag
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div
        ref={slidesRef}
        onTransitionEnd={(e) => {
          if (e.target === slidesRef.current && e.propertyName === "transform") finishRef.current?.();
        }}
        className="relative h-full w-full will-change-transform"
      >
        {prevTrack && (
          <div className="absolute inset-0 -translate-x-full" aria-hidden="true">
            {renderCover(prevTrack)}
          </div>
        )}
        {renderCover(track)}
        {nextTrack && (
          <div className="absolute inset-0 translate-x-full" aria-hidden="true">
            {renderCover(nextTrack)}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
