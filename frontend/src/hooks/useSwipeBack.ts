import { useRef, type TouchEvent } from "react";

/**
 * Standard mobile horizontal swipe-right-to-go-back gesture handler.
 * - Touches starting near the left edge (<= 44px) always trigger back on swipe right.
 * - Touches starting elsewhere trigger back on swipe right unless inside a swipeable queue row.
 */
export function useSwipeBack(onBack: () => void, enabled: boolean) {
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!enabled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const target = e.target as HTMLElement | null;
    const isLeftEdge = touch.clientX <= 44;
    if (
      !isLeftEdge &&
      target?.closest(
        "input, textarea, select, [data-no-swipe-back], [data-swipe-queue='true'], .overflow-x-auto"
      )
    ) {
      startRef.current = null;
      return;
    }
    startRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const onTouchEnd = (e: TouchEvent<HTMLElement>) => {
    if (!enabled || !startRef.current || e.changedTouches.length !== 1) {
      startRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    const dx = touch.clientX - startRef.current.x;
    const dy = touch.clientY - startRef.current.y;
    startRef.current = null;

    if (dx > 65 && dx > Math.abs(dy) * 1.4) {
      onBack();
    }
  };

  return { onTouchStart, onTouchEnd };
}
