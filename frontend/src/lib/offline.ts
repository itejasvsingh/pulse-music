import { db } from "./db";
import type { DeezerTrack, SaavnQuality, Track } from "./types";

const inflightDeezerResolve = new Map<string, Promise<Track | null>>();

export async function resolveDeezerTrack(
  dt: DeezerTrack
): Promise<Track | null> {
  const cached = await db.deezerResolved.get(dt.deezerId);
  if (cached?.track) return cached.track;

  const existing = inflightDeezerResolve.get(dt.deezerId);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch("/api/home/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dt),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      track: Track | null;
      unavailable?: boolean;
    };
    if (data.track) {
      await db.deezerResolved.put({
        deezerId: dt.deezerId,
        track: data.track,
        resolvedAt: Date.now(),
      });
      return data.track;
    }
    return null;
  })();

  inflightDeezerResolve.set(dt.deezerId, promise);
  try {
    return await promise;
  } finally {
    inflightDeezerResolve.delete(dt.deezerId);
  }
}

export interface ResolvedAudio {
  url: string;
  isOffline: boolean;
  artworkUrl?: string;
  cleanup: () => void;
}

const CLIENT_STREAM_TTL_MS = 8 * 60 * 1000; // Signed URLs are valid for 10 min
const clientStreamCache = new Map<
  string,
  { url: string; expiresAt: number }
>();
const inflightStreamRequests = new Map<string, Promise<string>>();

function getCachedClientStream(key: string): string | null {
  const entry = clientStreamCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    clientStreamCache.delete(key);
    return null;
  }
  return entry.url;
}

async function fetchStreamUrlCached(
  track: Track,
  quality: SaavnQuality
): Promise<string> {
  if (track.source === "saavn") {
    const direct =
      quality === "320kbps"
        ? track.streamUrl320 || track.streamUrl
        : track.streamUrl160 || track.streamUrl;
    if (direct) return direct;
  }

  const key = `${track.source}:${track.id}:${track.source === "saavn" ? quality : "default"}`;
  const cached = getCachedClientStream(key);
  if (cached) return cached;

  const existing = inflightStreamRequests.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const streamEndpoint = `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&quality=${quality}&mode=stream&sign=1`;
    const res = await fetch(streamEndpoint);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        String(err?.error || err?.detail || `Stream failed (HTTP ${res.status})`)
      );
    }
    const data = (await res.json()) as { url: string };
    if (!data.url) {
      throw new Error("Stream URL was empty");
    }
    clientStreamCache.set(key, {
      url: data.url,
      expiresAt: Date.now() + CLIENT_STREAM_TTL_MS,
    });
    return data.url;
  })();

  inflightStreamRequests.set(key, promise);
  try {
    return await promise;
  } finally {
    inflightStreamRequests.delete(key);
  }
}

export function prefetchStreamUrl(
  track: Track,
  quality: SaavnQuality = "160kbps"
): void {
  if (track.source === "saavn" && (track.streamUrl160 || track.streamUrl)) {
    return;
  }
  fetchStreamUrlCached(track, quality).catch(() => {});
}

/**
 * Offline-first audio resolver: checks IndexedDB before touching the network.
 */
export async function resolvePlayableAudio(
  track: Track,
  quality: SaavnQuality = "160kbps"
): Promise<ResolvedAudio> {
  const offline = await db.offlineDownloads.get(track.id);
  if (offline?.audioBlob) {
    const audioUrl = URL.createObjectURL(offline.audioBlob);
    const artworkUrl = offline.artworkBlob
      ? URL.createObjectURL(offline.artworkBlob)
      : undefined;
    return {
      url: audioUrl,
      isOffline: true,
      artworkUrl,
      cleanup: () => {
        URL.revokeObjectURL(audioUrl);
        if (artworkUrl) URL.revokeObjectURL(artworkUrl);
      },
    };
  }

  const url = await fetchStreamUrlCached(track, quality);
  return {
    url,
    isOffline: false,
    cleanup: () => {},
  };
}

let storagePersistRequested = false;

async function ensurePersistentStorage(): Promise<void> {
  if (storagePersistRequested) return;
  storagePersistRequested = true;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.persist === "function"
    ) {
      await navigator.storage.persist();
    }
  } catch {
    // Best-effort persistence request
  }
}

export async function downloadTrackForOffline(
  track: Track,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  quality: SaavnQuality = "160kbps",
  onStatus?: (status: string) => void
): Promise<{ usedSaavnFallback: boolean }> {
  await ensurePersistentStorage();
  onProgress?.(2);

  let audioRes: Response;
  let cleanupTimeout: (() => void) | null = null;

  if (track.source === "youtube") {
    onStatus?.("Preparing on server...");
    const signRes = await fetch(
      `/api/music/stream?id=${encodeURIComponent(track.id)}&source=youtube&quality=${quality}&mode=download&sign=1`,
      { signal }
    );
    if (!signRes.ok) {
      const err = await signRes.json().catch(() => ({}));
      throw new Error(
        String(
          err?.error ||
            err?.detail ||
            `Failed to sign YouTube download (HTTP ${signRes.status})`
        )
      );
    }
    const signJson = (await signRes.json()) as { url?: string };
    if (!signJson.url) {
      throw new Error("Signed YouTube download URL was empty");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90_000);
    const onParentAbort = () => controller.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    cleanupTimeout = () => {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onParentAbort);
    };

    try {
      audioRes = await fetch(signJson.url, { signal: controller.signal });
    } catch (err) {
      cleanupTimeout();
      throw err;
    }

    if (!audioRes.ok) {
      cleanupTimeout();
      const errBody = await audioRes.json().catch(() => null);
      const detail =
        errBody?.detail || errBody?.error || audioRes.statusText || "Download failed";
      throw new Error(`YouTube download failed (HTTP ${audioRes.status}): ${detail}`);
    }
  } else {
    let remoteUrl =
      quality === "320kbps"
        ? track.streamUrl320 || track.streamUrl
        : track.streamUrl160 || track.streamUrl;

    if (!remoteUrl) {
      const streamRes = await fetch(
        `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&quality=${quality}`,
        { signal }
      );
      if (!streamRes.ok) {
        const err = await streamRes.json().catch(() => ({}));
        throw new Error(String(err?.error || "Failed to get download stream"));
      }
      const streamJson = (await streamRes.json()) as { url?: string };
      remoteUrl = streamJson.url;
    }
    if (!remoteUrl) {
      throw new Error("Empty stream URL");
    }

    let directOk: Response | null = null;
    try {
      const directRes = await fetch(remoteUrl, { signal });
      if (directRes.ok) directOk = directRes;
    } catch {
      // CORS or network error -> fall back to proxy
    }
    audioRes =
      directOk ??
      (await fetch(`/api/proxy-audio?url=${encodeURIComponent(remoteUrl)}`, {
        signal,
      }));

    if (!audioRes.ok) {
      throw new Error(`Audio download failed (${audioRes.status})`);
    }
  }

  const contentLength = Number(audioRes.headers.get("content-length")) || 0;
  const contentType = (audioRes.headers.get("content-type") || "audio/mp4").toLowerCase();
  if (
    !contentType.startsWith("audio/") &&
    !contentType.startsWith("application/octet-stream")
  ) {
    cleanupTimeout?.();
    throw new Error(`Invalid audio response type: ${contentType}`);
  }

  let audioBlob: Blob;
  try {
    if (audioRes.body && contentLength > 0) {
      const reader = audioRes.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          const pct = Math.min(95, Math.round((received / contentLength) * 90) + 5);
          onProgress?.(pct);
          if (track.source === "youtube") {
            onStatus?.(`Downloading ${pct}%`);
          }
        }
      }
      if (received !== contentLength) {
        throw new Error("Incomplete download — please retry");
      }
      audioBlob = new Blob(chunks as BlobPart[], { type: contentType });
    } else {
      onProgress?.(50);
      if (track.source === "youtube") {
        onStatus?.("Downloading...");
      }
      audioBlob = await audioRes.blob();
      if (contentLength > 0 && audioBlob.size !== contentLength) {
        throw new Error("Incomplete download — please retry");
      }
    }
  } finally {
    cleanupTimeout?.();
    onStatus?.("");
  }

  if (audioBlob.size <= 10_000) {
    throw new Error("Downloaded audio was too small or empty");
  }

  let artworkBlob: Blob | null = null;
  if (track.image) {
    try {
      const artRes = await fetch(track.image, { signal });
      if (artRes.ok) {
        artworkBlob = await artRes.blob();
      }
    } catch {
      // Artwork caching is best-effort
    }
  }

  const sizeBytes = audioBlob.size + (artworkBlob?.size ?? 0);
  await db.offlineDownloads.put({
    id: track.id,
    source: track.source,
    title: track.title,
    artist: track.artist,
    album: track.album,
    image: track.image,
    duration: track.duration,
    audioBlob,
    artworkBlob,
    sizeBytes,
    downloadedAt: Date.now(),
  });

  onProgress?.(100);
  return { usedSaavnFallback: false };
}
