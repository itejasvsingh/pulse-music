import { useRef, type TouchEvent } from "react";

/**
 * Standard mobile horizontal swipe-right-to-go-back gesture handler.
 * Triggers `onBack` when the user swipes right (>65px, >1.4x vertical delta),
 * ignoring gestures inside inputs, range sliders, horizontal scrollers, or swipeable rows.
 */
export function useSwipeBack(onBack: () => void, enabled: boolean) {
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!enabled || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "input, textarea, select, [data-no-swipe-back], .overflow-x-auto"
      )
    ) {
      startRef.current = null;
      return;
    }
    const touch = e.touches[0];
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
