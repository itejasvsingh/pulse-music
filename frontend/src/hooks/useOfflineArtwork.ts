"use client";

import { useEffect, useState } from "react";
import { getOfflineArtworkUrl } from "@/lib/offline";

export function useOfflineArtworkUrl(
  trackId: string | undefined,
  fallbackUrl: string | undefined,
  preferOffline = true
): string {
  const [resolved, setResolved] = useState<{
    trackId: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    if (!trackId || !preferOffline) return;
    let cancelled = false;
    getOfflineArtworkUrl(trackId, fallbackUrl || "").then((url) => {
      if (!cancelled && url) {
        setResolved({ trackId, url });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [trackId, fallbackUrl, preferOffline]);

  if (preferOffline && trackId && resolved?.trackId === trackId && resolved.url) {
    return resolved.url;
  }
  return fallbackUrl || "";
}
