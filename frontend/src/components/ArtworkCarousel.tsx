"use client";

import { Music2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import type { Track } from "@/lib/types";

interface ArtworkCarouselProps {
  track: Track;
  artworkSrc: string;
  prevTrack: Track | null;
  nextTrack: Track | null;
  onPrev: () => void;
  onNext: () => void;
  /** Draws a cover some other way than the player's framed square. */
  renderCover?: (track: Track) => ReactNode;
  /** Size, and which direction the browser may still scroll. */
  className?: string;
  /** Shown over the covers without moving along. */
  children?: ReactNode;
}

function Cover({ src, title }: { src: string; title: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <div className="grid h-full w-full place-items-center px-6 py-3">
      <div className="pulse-fit-box grid h-full w-full place-items-center">
        <div className="pulse-fit-square overflow-hidden rounded-[1.75rem] bg-white/8 shadow-[0_14px_34px_rgb(0_0_0/0.35)]">
          {src && failedSrc !== src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt={title}
              draggable={false}
              onError={() => setFailedSrc(src)}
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
  renderCover = (song) => <Cover src={song.id === track.id ? artworkSrc : song.image} title={song.id === track.id ? `${song.title} cover` : ""} />,
  className = "min-h-0 flex-1 touch-none",
  children,
}: ArtworkCarouselProps) {
  const slidesRef = useRef<HTMLDivElement | null>(null);
  const finishRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef({ startX: 0, startY: 0, originX: 0, dx: 0, active: false });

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
    cancelFinish();
    const { clientX, clientY } = e.touches[0];
    dragRef.current = { startX: clientX, startY: clientY, originX: clientX, dx: 0, active: false };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const { clientX, clientY } = e.touches[0];
    const drag = dragRef.current;
    const dx = clientX - drag.startX;
    if (!drag.active && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(clientY - drag.startY) * 1.15) {
      drag.active = true;
      drag.originX = clientX;
    }
    if (!drag.active) return;
    const width = e.currentTarget.clientWidth || 390;
    drag.dx = Math.max(-width, Math.min(width, clientX - drag.originX));
    moveTo(drag.dx, false);
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const { active, dx } = dragRef.current;
    dragRef.current.active = false;
    if (!active) return;
    const width = e.currentTarget.clientWidth || 390;
    const threshold = Math.min(90, width * 0.22);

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
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    cancelFinish();
    moveTo(0, true);
  };

  return (
    <div
      className={`relative w-full overflow-hidden ${className}`}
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
