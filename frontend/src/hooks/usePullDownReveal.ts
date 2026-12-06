"use client";

import { useCallback, useRef, useState } from "react";

export function usePullDownReveal() {
  const [revealed, setRevealed] = useState(false);
  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number>(0);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (typeof window !== "undefined" && window.scrollY > 8) {
      startYRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    startYRef.current = touch.clientY;
    startXRef.current = touch.clientX;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (startYRef.current === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dy = touch.clientY - startYRef.current;
    const dx = Math.abs(touch.clientX - startXRef.current);
    if (dy > 34 && dy > dx * 1.3) {
      setRevealed(true);
      startYRef.current = null;
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    startYRef.current = null;
  }, []);

  return {
    revealed,
    setRevealed,
    pullDownHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}
