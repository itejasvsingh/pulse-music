"use client";

import { useEffect, useRef, type MouseEvent, type TouchEvent } from "react";

/** Handlers for an element that also does something when it is held down. */
export function useLongPress() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const held = useRef(false);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);

  return (onHold: () => void) => ({
    onTouchStart: (event: TouchEvent) => {
      cancel();
      held.current = false;
      if (event.touches.length !== 1) return;
      start.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        onHold();
      }, 450);
    },
    onTouchMove: (event: TouchEvent) => {
      const { clientX, clientY } = event.touches[0];
      if (Math.hypot(clientX - start.current.x, clientY - start.current.y) > 8) cancel();
    },
    onTouchEnd: (event: TouchEvent) => {
      cancel();
      // Letting go is not also a tap
      if (held.current) event.preventDefault();
    },
    onTouchCancel: cancel,
    // The phone's own menu for the picture underneath
    onContextMenu: (event: MouseEvent) => event.preventDefault(),
  });
}
