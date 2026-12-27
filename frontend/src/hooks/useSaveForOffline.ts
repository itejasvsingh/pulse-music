"use client";

import { useEffect, useRef } from "react";

/**
 * The service worker only keeps files it sees being loaded. Load the screens that normally wait
 * until they are opened, then everything this page loaded before the worker took over, so Pulse
 * still opens without a connection.
 */
export function useSaveForOffline(screens: Record<string, () => Promise<unknown>>) {
  const load = useRef(Object.values(screens));

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const save = async () => {
      await Promise.all(load.current.map((loadScreen) => loadScreen()));
      const files = performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((url) => url.startsWith(`${location.origin}/_next/static/`));
      await Promise.all([...new Set(files)].map((url) => fetch(url)));
    };

    void navigator.serviceWorker.ready.then(() => {
      if (cancelled) return;
      // Once the app has settled, so it doesn't slow down opening
      timer = setTimeout(() => {
        if (navigator.onLine) save().catch(() => {});
      }, 5000);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
}
