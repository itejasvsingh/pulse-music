"use client";

import { useEffect } from "react";

/**
 * The service worker only keeps files it sees being loaded. On the first visit it takes over after
 * the page has loaded, so ask for those files once more and Pulse still opens without a connection.
 */
export function useSaveForOffline() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const save = () => {
      const files = performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((url) => url.startsWith(`${location.origin}/_next/static/`));
      // One file that fails must not stop the others
      void Promise.allSettled([...new Set(files)].map((url) => fetch(url)));
    };

    void navigator.serviceWorker.ready.then(() => {
      if (cancelled) return;
      // Soon, as the connection can go at any time; the browser already has these files
      timer = setTimeout(() => {
        if (navigator.onLine) save();
      }, 1000);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
}
