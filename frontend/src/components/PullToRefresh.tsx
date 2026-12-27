"use client";

import { Loader2, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const TRIGGER = 72;
const MAX = 104;

interface PullToRefreshProps {
  enabled: boolean;
  /** Resolves once there is something new to show, or nothing more to wait for. */
  onRefresh: () => Promise<void>;
}

/** Pull the page down from its top to refresh it. */
export function PullToRefresh({ enabled, onRefresh }: PullToRefreshProps) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  });

  useEffect(() => {
    if (!enabled || refreshing) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;

    const reset = () => {
      start = null;
      pulling = false;
      distance = 0;
      setDragging(false);
      setPull(0);
    };
    const onStart = (event: TouchEvent) => {
      const target = event.target as Element | null;
      if (event.touches.length !== 1) return reset();
      const onPage = target?.closest("main") && !target.closest("[role=dialog], [role=slider], input, .overflow-x-auto");
      start = window.scrollY <= 0 && onPage ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.hypot(dx, dy) < 10) return;
        // Decided once, so scrolling up or swiping sideways never turns into a refresh
        if (dy < Math.abs(dx) * 1.5 || window.scrollY > 0) {
          start = null;
          return;
        }
        pulling = true;
        setDragging(true);
      }
      distance = Math.min(MAX, Math.max(0, dy - 10) * 0.5);
      setPull(distance);
    };
    const onEnd = () => {
      const go = pulling && distance >= TRIGGER;
      reset();
      if (!go) return;
      setRefreshing(true);
      void refresh.current().finally(() => setRefreshing(false));
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
      setDragging(false);
      setPull(0);
    };
  }, [enabled, refreshing]);

  const offset = refreshing ? TRIGGER : pull;
  return (
    <div
      role="status"
      className={`pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-30 flex justify-center ${dragging ? "" : "transition duration-200"}`}
      style={{ transform: `translateY(${offset - 48}px)`, opacity: Math.min(1, offset / 40) }}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-foreground text-background shadow-lg">
        {refreshing ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <RotateCw
            className={`h-5 w-5 ${pull >= TRIGGER ? "" : "opacity-50"}`}
            style={{ transform: `rotate(${(pull / TRIGGER) * 270}deg)` }}
          />
        )}
      </span>
      {refreshing && <span className="sr-only">Refreshing</span>}
    </div>
  );
}
