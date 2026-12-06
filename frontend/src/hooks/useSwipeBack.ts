import { useRef, type TouchEvent } from "react";

/**
 * Horizontal swipe-back gesture handler for mobile sub-views.
 * Triggers `onBack` when the user swipes horizontally (>70px, >1.5x vertical delta),
 * ignoring gestures that start inside inputs or horizontally scrollable containers.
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

    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      onBack();
    }
  };

  return { onTouchStart, onTouchEnd };
}
