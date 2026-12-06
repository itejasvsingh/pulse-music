import { useRef, type TouchEvent } from "react";

/**
 * Standard mobile horizontal swipe-to-go-back gesture handler.
 * - Touches starting near the left edge (<= 44px) trigger back on swipe right.
 * - Touches starting near the right edge (>= innerWidth - 44px) trigger back on swipe left.
 * - Touches starting elsewhere trigger back on swipe right or swipe left unless inside a swipeable row or input.
 */
export function useSwipeBack(onBack: () => void, enabled: boolean) {
  const startRef = useRef<{
    x: number;
    y: number;
    edge: "left" | "right" | "none";
  } | null>(null);

  const onTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!enabled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const target = e.target as HTMLElement | null;
    const isLeftEdge = touch.clientX <= 44;
    const isRightEdge =
      typeof window !== "undefined" &&
      touch.clientX >= window.innerWidth - 44;
    const isEdge = isLeftEdge || isRightEdge;
    if (
      !isEdge &&
      target?.closest(
        "input, textarea, select, [data-no-swipe-back], [data-swipe-queue='true'], .overflow-x-auto"
      )
    ) {
      startRef.current = null;
      return;
    }
    startRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      edge: isLeftEdge ? "left" : isRightEdge ? "right" : "none",
    };
  };

  const onTouchEnd = (e: TouchEvent<HTMLElement>) => {
    if (!enabled || !startRef.current || e.changedTouches.length !== 1) {
      startRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    const dx = touch.clientX - startRef.current.x;
    const dy = touch.clientY - startRef.current.y;
    const edge = startRef.current.edge;
    startRef.current = null;

    const absDy = Math.abs(dy);
    const swipeRight = dx > 65 && dx > absDy * 1.4;
    const swipeLeft = dx < -65 && Math.abs(dx) > absDy * 1.4;

    if (
      (edge === "left" && swipeRight) ||
      (edge === "right" && swipeLeft) ||
      (edge === "none" && (swipeRight || swipeLeft))
    ) {
      onBack();
    }
  };

  return { onTouchStart, onTouchEnd };
}
