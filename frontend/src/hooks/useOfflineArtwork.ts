"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getCachedOfflineArtworkObjectUrl } from "@/lib/artwork-cache";
import { getOfflineArtworkUrl } from "@/lib/offline";
import { songWithCover, subscribeToSavedCovers } from "@/lib/saved-covers";

/** The cover saved with a download, or `fallbackUrl` until it is read or when there is none. */
export function useOfflineArtworkUrl(
  trackId: string | undefined,
  fallbackUrl: string | undefined,
  preferOffline = true
): string {
  const wanted = preferOffline && trackId ? trackId : "";
  const [resolved, setResolved] = useState({ trackId: "", url: "" });

  useEffect(() => {
    if (!wanted || getCachedOfflineArtworkObjectUrl(wanted)) return;
    let cancelled = false;
    getOfflineArtworkUrl(wanted)
      .then((url) => !cancelled && url && setResolved({ trackId: wanted, url }))
      .catch((error: unknown) => console.warn("Reading a saved cover failed", error));
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  const saved = wanted && (getCachedOfflineArtworkObjectUrl(wanted) || (resolved.trackId === wanted && resolved.url));
  return saved || fallbackUrl || "";
}

function subscribeToConnection(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * A cover from the web, or the one saved with a download when the web one can't be had.
 * With `trackId` the saved one comes first. The address is empty when there is nothing to show.
 */
export function useCover(src: string, trackId = ""): { url: string; onError: () => void } {
  const [failed, setFailed] = useState<string[]>([]);
  const online = useSyncExternalStore(subscribeToConnection, () => navigator.onLine, () => true);
  const songId = useSyncExternalStore(subscribeToSavedCovers, () => songWithCover(src), () => "");
  const saved = useOfflineArtworkUrl(trackId || songId, "", Boolean(trackId) || !online || failed.includes(src));
  const url = [saved, src].find((candidate) => candidate && !failed.includes(candidate)) ?? "";
  // A cover that failed without a connection deserves another try with one
  useEffect(() => {
    const retry = () => setFailed([]);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);
  return { url, onError: () => setFailed((list) => (url && !list.includes(url) ? [...list, url] : list)) };
}
