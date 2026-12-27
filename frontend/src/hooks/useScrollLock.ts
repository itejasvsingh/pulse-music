"use client";

import { useEffect } from "react";

let locks = 0;

/** Keeps the page behind a sheet from scrolling while `locked`. */
export function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    const root = document.documentElement;
    locks += 1;
    root.style.overflow = "hidden";
    return () => {
      locks -= 1;
      if (locks === 0) root.style.overflow = "";
    };
  }, [locked]);
}
