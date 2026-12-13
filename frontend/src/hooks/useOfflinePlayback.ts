"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { resolvePlayableAudio } from "@/lib/offline";
import { SaavnQuality } from "@/lib/types";
import { useOfflineStore } from "@/stores";

interface OfflinePlaybackResult {
  src: string | null;
  isOffline: boolean;
  loading: boolean;
  error: Error | null;
  reload: () => Promise<void>;
}

interface UseOfflinePlaybackOptions {
  track: { id: string; source: "saavn" | "youtube"; title: string; artist: string; album: string; image: string; duration: number } | null;
  saavnQuality: SaavnQuality;
  onProgress?: (progress: number) => void;
  onStatusChange?: (status: "pending" | "downloading" | "completed" | "failed") => void;
}

/**
 * Hook for offline-first audio playback.
 * Integrates with Service Worker cache for streaming and IndexedDB for downloads.
 * Priority: SW cache (if available) → IndexedDB offline blob → Network stream
 */
export function useOfflinePlayback(
  options: UseOfflinePlaybackOptions
): OfflinePlaybackResult {
  const { track, saavnQuality, onProgress, onStatusChange } = options;
  const [src, setSrc] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  
  const { setDownloadProgress } = useOfflineStore();
  const abortRef = useRef<AbortController | null>(null);
  const trackRef = useRef(track);
  const mountedRef = useRef(true);

  useEffect(() => {
    trackRef.current = track;
  }, [track]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!trackRef.current) {
      setSrc(null);
      setIsOffline(false);
      setLoading(false);
      return;
    }

    abortRef.current = new AbortController();
    setLoading(true);
    setError(null);

    try {
      const result = await resolvePlayableAudio(trackRef.current, saavnQuality);

      if (!mountedRef.current) return;

      setSrc(result.url);
      setIsOffline(result.isOffline);
      onStatusChange?.("completed");
      setDownloadProgress(trackRef.current.id, { 
        progress: 100, 
        status: "completed" 
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      
      console.error("[useOfflinePlayback] Failed:", err);
      const error = err instanceof Error ? err : new Error(String(err));
      setError(error);
      onStatusChange?.("failed");
      setDownloadProgress(trackRef.current!.id, { 
        status: "failed", 
        error: error.message 
      });
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [onProgress, onStatusChange, setDownloadProgress, saavnQuality]);

  useEffect(() => {
    load();
    return () => {
      abortRef.current?.abort();
    };
  }, [load]);

  const reload = useCallback(async () => {
    await load();
  }, [load]);

  return { src, isOffline, loading, error, reload };
}

/**
 * Hook to check if a track is available offline (in IndexedDB or SW cache)
 */
export function useTrackOfflineStatus(trackId: string | null) {
  const [isAvailable, setIsAvailable] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!trackId) {
      setTimeout(() => setIsAvailable(false), 0);
      return;
    }

    const check = async () => {
      setChecking(true);
      try {
        // Check IndexedDB first
        const { db } = await import("@/lib/db");
        const offlineMeta = await db.offlineMeta.get(trackId);
        
        if (offlineMeta) {
          setIsAvailable(true);
          setChecking(false);
          return;
        }

        // Check Service Worker cache
        if ("caches" in window) {
          const cache = await caches.open("audio-streams");
          const response = await cache.match(`/api/audio/${trackId}`);
          if (response) {
            setIsAvailable(true);
            setChecking(false);
            return;
          }
        }

        setIsAvailable(false);
      } catch {
        setIsAvailable(false);
      } finally {
        setChecking(false);
      }
    };

    check();
  }, [trackId]);

  return { isAvailable, checking };
}

/**
 * Prefetch a track into SW cache for instant playback
 */
export async function prefetchTrack(trackId: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/audio/${trackId}`, {
      method: "HEAD",
      headers: { "X-Prefetch": "true" },
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Clear a track from SW cache
 */
export async function clearTrackCache(trackId: string): Promise<void> {
  try {
    const cache = await caches.open("audio-streams");
    await cache.delete(`/api/audio/${trackId}`);
  } catch {
    // Ignore errors
  }
}