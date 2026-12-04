import { db } from "./db";
import type { SaavnQuality, Track } from "./types";

export interface ResolvedAudio {
  url: string;
  isOffline: boolean;
  artworkUrl?: string;
  cleanup: () => void;
}

const CLIENT_STREAM_TTL_MS = 25 * 60 * 1000;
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
    const res = await fetch(
      `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&quality=${quality}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || "Failed to fetch stream URL");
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

export async function downloadTrackForOffline(
  track: Track,
  onProgress?: (pct: number) => void
): Promise<void> {
  onProgress?.(5);

  const streamRes = await fetch(
    `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
  );
  if (!streamRes.ok) {
    const err = await streamRes.json().catch(() => ({}));
    throw new Error(err?.error || "Failed to get download stream");
  }
  const { url: remoteUrl, source: resolvedSource } =
    (await streamRes.json()) as { url: string; source?: string };
  if (!remoteUrl) throw new Error("Empty stream URL");

  const audioRes = await fetch(
    `/api/proxy-audio?url=${encodeURIComponent(remoteUrl)}`
  );
  if (!audioRes.ok) {
    if (track.source === "youtube" && resolvedSource !== "saavn-fallback") {
      throw new Error(
        "YouTube offline download blocked (IP-bound stream) — try Saavn"
      );
    }
    throw new Error(`Audio download failed (${audioRes.status})`);
  }

  const contentLength = Number(audioRes.headers.get("content-length")) || 0;
  const contentType = audioRes.headers.get("content-type") || "audio/mp4";

  let audioBlob: Blob;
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
      }
    }
    audioBlob = new Blob(chunks as BlobPart[], { type: contentType });
  } else {
    onProgress?.(50);
    audioBlob = await audioRes.blob();
  }

  let artworkBlob: Blob | null = null;
  if (track.image) {
    try {
      const artRes = await fetch(track.image);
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
}
