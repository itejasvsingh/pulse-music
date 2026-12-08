"use client";

import { useEffect, useState } from "react";
import { getOfflineArtworkUrl } from "@/lib/offline";

const offlineArtworkMemoryCache = new Map<string, string>();
const MAX_OFFLINE_ARTWORK_CACHE = 400;

export function useOfflineArtworkUrl(
  trackId: string | undefined,
  fallbackUrl: string | undefined,
  preferOffline = true
): string {
  const cachedMem =
    preferOffline && trackId ? offlineArtworkMemoryCache.get(trackId) : undefined;
  const [resolved, setResolved] = useState<{
    trackId: string;
    url: string;
  } | null>(cachedMem && trackId ? { trackId, url: cachedMem } : null);

  useEffect(() => {
    if (!trackId || !preferOffline) return;
    if (offlineArtworkMemoryCache.has(trackId)) return;
    let cancelled = false;
    getOfflineArtworkUrl(trackId, fallbackUrl || "").then((url) => {
      if (url) {
        if (offlineArtworkMemoryCache.size >= MAX_OFFLINE_ARTWORK_CACHE) {
          const oldest = offlineArtworkMemoryCache.keys().next().value;
          if (oldest) offlineArtworkMemoryCache.delete(oldest);
        }
        offlineArtworkMemoryCache.set(trackId, url);
      }
      if (!cancelled && url) {
        setResolved({ trackId, url });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [trackId, fallbackUrl, preferOffline]);

  if (preferOffline && trackId) {
    if (cachedMem) return cachedMem;
    if (resolved?.trackId === trackId && resolved.url) {
      return resolved.url;
    }
  }
  return fallbackUrl || "";
}
