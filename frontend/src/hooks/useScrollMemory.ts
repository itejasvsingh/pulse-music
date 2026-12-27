"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/** Remembers how far each screen was scrolled, and goes back there when it is shown again. */
export function useScrollMemory(screen: string) {
  const positions = useRef(new Map<string, number>());
  const current = useRef(screen);

  useEffect(() => {
    // Otherwise the browser also restores a position on Back, over this one
    window.history.scrollRestoration = "manual";
    const onScroll = () => positions.current.set(current.current, window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    if (current.current === screen) return;
    // A page that was closed starts at the top the next time it is opened
    if (current.current.startsWith(`${screen}/`)) positions.current.delete(current.current);
    current.current = screen;
    window.scrollTo(0, positions.current.get(screen) ?? 0);
  }, [screen]);
}
