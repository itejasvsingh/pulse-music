import {
  blobToDataUrl,
  fetchHdArtworkBlobWithFallback,
  getCachedOfflineArtworkObjectUrl,
  getHdArtworkCandidates,
  revokeOfflineArtworkUrl,
  setCachedOfflineArtworkObjectUrl,
} from "./artwork-cache";
import { runWithQuotaGuard } from "./offline-quota";
import { db, type OfflineMetaRecord } from "./db";
import { upgradeSize } from "./download-upgrade";
import { getDownloadQuality } from "./download-quality";
import { getNativePlayer } from "./native-player";
import type { LyricsPayload } from "./lyrics";
import {
  selectStreamCacheEvictions,
  STREAM_CACHE_MAX_BYTES,
  STREAM_CACHE_MAX_TRACKS,
} from "./stream-cache";
import {
  fetchSaavnAudioWithFallback,
  selectStreamUrls,
} from "./saavn-stream";
import type { DeezerTrack, Track } from "./types";

export async function fetchTrackLyrics(track: Track): Promise<LyricsPayload> {
  const cached = await db.lyricsCache.get(track.id).catch(() => undefined);
  if (cached) {
    return {
      syncedLyrics: cached.syncedLyrics,
      plainLyrics: cached.plainLyrics,
      instrumental: cached.instrumental,
      translatedLyrics: cached.translatedLyrics ?? null,
      translationLang: cached.translationLang,
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { syncedLyrics: null, plainLyrics: null, instrumental: false };
  }

  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
    duration: String(Math.round(track.duration || 0)),
  });
  const res = await fetch(`/api/music/lyrics?${params.toString()}`);
  if (!res.ok) {
    return { syncedLyrics: null, plainLyrics: null, instrumental: false };
  }
  const data = (await res.json()) as LyricsPayload;
  await db.lyricsCache
    .put({
      trackId: track.id,
      syncedLyrics: data.syncedLyrics ?? null,
      plainLyrics: data.plainLyrics ?? null,
      instrumental: Boolean(data.instrumental),
      updatedAt: Date.now(),
    })
    .catch(() => {});
  return data;
}

export async function fetchTranslatedLyricsLines(
  track: Track,
  lines: string[],
  targetLang = "en"
): Promise<string[] | null> {
  if (lines.length === 0) return null;
  const cached = await db.lyricsCache.get(track.id).catch(() => undefined);
  if (cached?.translatedLyrics && cached.translationLang === targetLang) {
    try {
      const parsed = JSON.parse(cached.translatedLyrics) as unknown;
      if (Array.isArray(parsed) && parsed.length === lines.length) {
        return parsed.map((item) => String(item ?? ""));
      }
    } catch {
      // Ignore malformed cache
    }
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }

  const res = await fetch("/api/music/lyrics/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lines, targetLang }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { translatedLines?: string[] };
  if (!Array.isArray(data.translatedLines) || data.translatedLines.length !== lines.length) {
    return null;
  }

  if (cached) {
    await db.lyricsCache
      .update(track.id, {
        translatedLyrics: JSON.stringify(data.translatedLines),
        translationLang: targetLang,
        updatedAt: Date.now(),
      })
      .catch(() => {});
  } else {
    await db.lyricsCache
      .put({
        trackId: track.id,
        syncedLyrics: null,
        plainLyrics: null,
        translatedLyrics: JSON.stringify(data.translatedLines),
        translationLang: targetLang,
        updatedAt: Date.now(),
      })
      .catch(() => {});
  }

  return data.translatedLines;
}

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
  fallbackUrl?: string;
  streamSource?: string;
  isOffline: boolean;
  artworkUrl?: string;
  cleanup: () => void;
}

interface StreamCacheEntry {
  url: string;
  fallbackUrl?: string;
  source?: string;
  expiresAt: number;
}

const CLIENT_STREAM_TTL_MS = 25 * 60 * 1000;
const SIGNED_URL_TTL_MS = 8 * 60 * 1000;
const SESSION_CACHE_PREFIX = "pulse_stream_v1:";
const streamUrlCache = new Map<string, StreamCacheEntry>();
const inflightStreamRequests = new Map<string, Promise<StreamCacheEntry>>();

function buildStreamCacheKey(track: Track): string {
  return track.source === "youtube"
    ? `yt:${track.id}`
    : `${track.source}:${track.id}`;
}

function getCachedClientStream(key: string): StreamCacheEntry | null {
  const mem = streamUrlCache.get(key);
  if (mem) {
    if (Date.now() < mem.expiresAt) return mem;
    streamUrlCache.delete(key);
  }
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as StreamCacheEntry;
        if (parsed?.url && Date.now() < parsed.expiresAt) {
          streamUrlCache.set(key, parsed);
          return parsed;
        }
        window.sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${key}`);
      }
    } catch {
      // Ignore sessionStorage errors (e.g. private browsing quota)
    }
  }
  return null;
}

function setCachedClientStream(key: string, entry: StreamCacheEntry): void {
  streamUrlCache.set(key, entry);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        `${SESSION_CACHE_PREFIX}${key}`,
        JSON.stringify(entry)
      );
    } catch {
      // Ignore sessionStorage errors
    }
  }
}

export function hasCachedStreamUrl(
  track: Track
): boolean {
  return getCachedClientStream(buildStreamCacheKey(track)) !== null;
}

export function evictCachedStreamUrl(
  track: Track
): void {
  const key = buildStreamCacheKey(track);
  streamUrlCache.delete(key);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${key}`);
    } catch {
      // Ignore
    }
  }
}

/** Lets the server look for the same song elsewhere when YouTube refuses. */
function songParams({ title, artist, duration }: Track): string {
  return `&${new URLSearchParams({ title, artist, duration: String(duration) })}`;
}

async function fetchStreamEntryCached(
  track: Track
): Promise<StreamCacheEntry> {
  const key = buildStreamCacheKey(track);
  const cached = getCachedClientStream(key);
  if (cached) return cached;

  const existing = inflightStreamRequests.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<StreamCacheEntry> => {
    const streamEndpoint = `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&mode=stream&sign=1${track.source === "youtube" ? songParams(track) : ""}`;
    const res = await fetch(streamEndpoint);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        String(err?.error || err?.detail || `Stream failed (HTTP ${res.status})`)
      );
    }
    const data = (await res.json()) as {
      url?: string;
      directUrl?: string;
      source?: string;
    };
    const { primaryUrl, fallbackUrl } = selectStreamUrls(track.source, data);
    if (!primaryUrl) {
      throw new Error("Stream URL was empty");
    }
    const ttl =
      data.source === "rapidapi" && data.directUrl
        ? CLIENT_STREAM_TTL_MS
        : SIGNED_URL_TTL_MS;

    const entry: StreamCacheEntry = {
      url: primaryUrl,
      fallbackUrl,
      source: data.source || track.source,
      expiresAt: Date.now() + ttl,
    };
    setCachedClientStream(key, entry);
    return entry;
  })();

  inflightStreamRequests.set(key, promise);
  try {
    return await promise;
  } finally {
    inflightStreamRequests.delete(key);
  }
}

export async function fetchYouTubeRenderStreamUrl(
  track: Track
): Promise<string | null> {
  if (track.source !== "youtube") return null;
  try {
    const res = await fetch(
      `/api/music/stream?id=${encodeURIComponent(track.id)}&source=youtube&mode=stream&provider=render&sign=1${songParams(track)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return data.url || null;
  } catch {
    return null;
  }
}

/**
 * Offline-first audio resolver: checks IndexedDB before touching the network.
 */

function warnStorageError(action: string, error: unknown): void {
  if (process.env.NODE_ENV === "development") {
    console.warn(`[Pulse] ${action}`, error);
  }
}

async function getOfflineDownload(trackId: string) {
  try {
    return await db.offlineDownloads.get(trackId);
  } catch (error) {
    warnStorageError(
      "Could not read offline download; continuing with stream lookup",
      error
    );
    return undefined;
  }
}

export async function getCachedStreamBlob(trackId: string): Promise<Blob | null> {
  let cachedStream;
  try {
    cachedStream = await db.streamCache.get(trackId);
  } catch (error) {
    warnStorageError(
      "Could not read stream cache; continuing with network playback",
      error
    );
    return null;
  }
  if (!cachedStream?.audioBlob) return null;
  void db.streamCache
    .update(trackId, { lastPlayedAt: Date.now() })
    .catch((error: unknown) => {
      warnStorageError("Could not update stream cache usage", error);
    });
  return cachedStream.audioBlob;
}

export async function putCachedStreamBlob(
  trackId: string,
  blob: Blob,
  mimeType?: string
): Promise<void> {
  if (!blob || blob.size < 1024) return;
  const alreadyOffline = await getOfflineDownload(trackId);
  if (alreadyOffline?.audioBlob) return;

  try {
    await db.streamCache.put({
      trackId,
      audioBlob: blob,
      mimeType: mimeType || blob.type || "audio/mp4",
      sizeBytes: blob.size,
      lastPlayedAt: Date.now(),
    });

    const all = await db.streamCache.orderBy("lastPlayedAt").toArray();
    const toDelete = selectStreamCacheEvictions(
      all,
      STREAM_CACHE_MAX_TRACKS,
      STREAM_CACHE_MAX_BYTES
    );
    if (toDelete.length > 0) {
      await db.streamCache.bulkDelete(toDelete);
    }
  } catch (error) {
    warnStorageError(
      "Could not write stream cache; playback remains unaffected",
      error
    );
  }
}

export { revokeOfflineArtworkUrl };

export async function getOfflineArtworkUrl(
  trackId: string,
  fallbackUrl = ""
): Promise<string> {
  const cached = getCachedOfflineArtworkObjectUrl(trackId);
  if (cached) return cached;
  const offline = await getOfflineDownload(trackId);
  if (offline?.artworkBlob) {
    return setCachedOfflineArtworkObjectUrl(trackId, offline.artworkBlob);
  }
  return fallbackUrl;
}

/**
 * Replaces the sound of a downloaded Saavn song by the 320 kbps one. False when there is none.
 * The old copy stays until the new one is complete.
 */
export async function upgradeDownload(
  song: OfflineMetaRecord,
  signal: AbortSignal,
  onProgress: (percent: number) => void
): Promise<boolean> {
  const link = await fetch(`/api/music/stream?id=${encodeURIComponent(song.id)}&source=saavn&mode=download`, { signal });
  if (!link.ok) throw new Error(`Stream lookup failed (${link.status})`);
  const { url, directUrl } = (await link.json()) as { url: string; directUrl?: string };
  if (!/_320\.\w+/.test(decodeURIComponent(directUrl ?? url))) {
    await db.offlineMeta.update(song.id, { bestAudio: true });
    return false;
  }
  const response = await fetchSaavnAudioWithFallback(directUrl ?? url, url, fetch, signal);
  const type = response.headers.get("content-type") ?? "";
  if (type && !/^(audio\/|application\/octet-stream)/i.test(type)) throw new Error(`Not a song: ${type}`);
  const expected = Number(response.headers.get("content-length")) || 0;
  const estimate = expected || upgradeSize([song]);
  const chunks: BlobPart[] = [];
  let received = 0;
  if (!response.body) throw new Error("Empty answer");
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    chunks.push(part.value);
    received += part.value.byteLength;
    onProgress(Math.min(99, Math.round((received / estimate) * 100)));
  }
  if (received < 10_000 || (expected > 0 && received !== expected)) throw new Error("Incomplete download");
  signal.throwIfAborted();

  const audioBlob = new Blob(chunks, { type: type.startsWith("audio/") ? type : "audio/mp4" });
  // First, so that being stopped in between only means doing this song again
  await getNativePlayer()?.copyDownload(song.id, audioBlob);
  let replaced = false;
  await runWithQuotaGuard(() =>
    db.transaction("rw", db.offlineDownloads, db.offlineMeta, async () => {
      const saved = await db.offlineDownloads.get(song.id);
      if (!saved) return; // Deleted meanwhile
      const sizeBytes = audioBlob.size + (saved.artworkBlob?.size ?? 0);
      await db.offlineDownloads.update(song.id, { audioBlob, sizeBytes });
      await db.offlineMeta.update(song.id, { sizeBytes, bestAudio: true });
      replaced = true;
    })
  );
  return replaced;
}

/** Gives downloads that were saved without their cover one, for when there is no connection. */
export async function saveMissingCovers(): Promise<void> {
  const missing = await db.offlineDownloads.filter((song) => !song.artworkBlob).primaryKeys();
  for (const id of missing) {
    if (!navigator.onLine) return;
    const song = await db.offlineMeta.get(id);
    const cover = song && (await fetchHdArtworkBlobWithFallback(song.image, song));
    if (cover) await db.offlineDownloads.update(id, { artworkBlob: cover.blob, artworkMimeType: cover.mimeType });
  }
}

export async function getMediaSessionArtworkUrl(
  track: Pick<Track, "id" | "source" | "image">
): Promise<string> {
  const offline = await getOfflineDownload(track.id);
  if (offline?.artworkBlob) {
    const dataUrl = await blobToDataUrl(track.id, offline.artworkBlob);
    if (dataUrl) return dataUrl;
    return setCachedOfflineArtworkObjectUrl(track.id, offline.artworkBlob);
  }
  const trimmed = track.image?.trim() ?? "";
  if (
    trimmed.includes("googleusercontent.com") ||
    trimmed.includes("ggpht.com") ||
    trimmed.includes("saavncdn.com")
  ) {
    return getHdArtworkCandidates(trimmed, track)[0] ?? trimmed;
  }
  if (trimmed) return trimmed;
  if (track.source === "youtube" && track.id) {
    return `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
  }
  return "";
}

export async function resolvePlayableAudio(
  track: Track
): Promise<ResolvedAudio> {
  const offline = await getOfflineDownload(track.id);
  if (offline?.audioBlob) {
    const audioUrl = URL.createObjectURL(offline.audioBlob);
    const artworkUrl = offline.artworkBlob
      ? setCachedOfflineArtworkObjectUrl(track.id, offline.artworkBlob)
      : undefined;
    return {
      url: audioUrl,
      streamSource: "offline",
      isOffline: true,
      artworkUrl,
      cleanup: () => {
        URL.revokeObjectURL(audioUrl);
      },
    };
  }

  const cachedBlob = await getCachedStreamBlob(track.id);
  if (cachedBlob) {
    const audioUrl = URL.createObjectURL(cachedBlob);
    return {
      url: audioUrl,
      streamSource: "offline",
      isOffline: false,
      cleanup: () => {
        URL.revokeObjectURL(audioUrl);
      },
    };
  }

  const entry = await fetchStreamEntryCached(track);
  return {
    url: entry.url,
    fallbackUrl: entry.fallbackUrl,
    streamSource: entry.source,
    isOffline: false,
    cleanup: () => {},
  };
}

/** A whole song in memory, so it can start without waiting for the network. */
export async function loadSong(
  source: { url: string; fallbackUrl?: string },
  signal: AbortSignal
): Promise<{ url: string; cleanup: () => void }> {
  const response = await fetchSaavnAudioWithFallback(source.url, source.fallbackUrl, fetch, signal);
  const type = response.headers.get("content-type") ?? "";
  const data = await response.arrayBuffer();
  const expected = Number(response.headers.get("content-length")) || 0;
  if (data.byteLength < 10_000 || (expected > 0 && data.byteLength !== expected)) throw new Error("Incomplete song");
  const url = URL.createObjectURL(new Blob([data], { type: type.startsWith("audio/") ? type : "audio/mp4" }));
  return { url, cleanup: () => URL.revokeObjectURL(url) };
}

export type StoragePersistenceStatus =
  | "persistent"
  | "best-effort"
  | "unsupported";

export async function getStoragePersistenceStatus(): Promise<StoragePersistenceStatus> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.persisted !== "function"
  ) {
    return "unsupported";
  }
  try {
    const persisted = await navigator.storage.persisted();
    return persisted ? "persistent" : "best-effort";
  } catch {
    return "unsupported";
  }
}

let storagePersistPromise: Promise<StoragePersistenceStatus> | null = null;

export async function requestPersistentStorage(): Promise<StoragePersistenceStatus> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.persist !== "function"
  ) {
    return "unsupported";
  }
  if (!storagePersistPromise) {
    storagePersistPromise = navigator.storage
      .persist()
      .then((granted): StoragePersistenceStatus =>
        granted ? "persistent" : "best-effort"
      )
      .catch((): StoragePersistenceStatus => "best-effort")
      .finally(() => {
        storagePersistPromise = null;
      });
  }
  return storagePersistPromise;
}

export async function downloadTrackForOffline(
  track: Track,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  onStatus?: (status: string) => void
): Promise<{ usedSaavnFallback: boolean }> {
  await requestPersistentStorage();
  onProgress?.(2);

  const existingOffline = await getOfflineDownload(track.id);
  if (existingOffline?.audioBlob) {
    onProgress?.(100);
    return { usedSaavnFallback: false };
  }

  const existingCachedStream = await getCachedStreamBlob(track.id);
  let audioRes!: Response;
  let cleanupTimeout: (() => void) | null = null;
  let fallbackMimeType: string | undefined;
  const dlStart = performance.now();
  const elapsedMs = () => Math.round(performance.now() - dlStart);
  let lastLoggedPct = -25;

  let audioBlob: Blob;
  try {
    if (existingCachedStream && existingCachedStream.size > 10_000) {
      onProgress?.(90);
      onStatus?.("Saving offline...");
      audioBlob = existingCachedStream;
    } else {
    if (track.source === "youtube") {
      onStatus?.("Preparing download...");
    console.log(`[Pulse Download] stage=signing id=${track.id} t=0ms`);
    const signRes = await fetch(
      `/api/music/stream?id=${encodeURIComponent(track.id)}&source=youtube&mode=download&sign=1${songParams(track)}`,
      { signal }
    );
    if (!signRes.ok) {
      const err = await signRes.json().catch(() => ({}));
      const msg = String(
        err?.error ||
          err?.detail ||
          `Failed to sign YouTube download (HTTP ${signRes.status})`
      );
      console.error(`[Pulse Download] stage=error phase=signing ms=${elapsedMs()} ${msg}`);
      throw new Error(msg);
    }
    const formatHttpError = async (res: Response, label: string): Promise<string> => {
      const errBody = await res.json().catch(() => null);
      const detail =
        errBody?.detail || errBody?.error || res.statusText || "Download failed";
      let attemptsSummary = "";
      if (Array.isArray(errBody?.attempts) && errBody.attempts.length > 0) {
        attemptsSummary = errBody.attempts
          .slice(0, 3)
          .map((a: unknown) => {
            if (typeof a === "string") return a;
            if (a && typeof a === "object") {
              const rec = a as { tier?: string; error?: string };
              return `${rec.tier ?? "tier"}: ${rec.error ?? "failed"}`;
            }
            return "";
          })
          .filter(Boolean)
          .join("; ");
      }
      return attemptsSummary
        ? `${label} (${res.status}): ${attemptsSummary}`
        : `${label} (${res.status}): ${detail}`;
    };

    const tryFetchAudio = async (
      targetUrl: string,
      headerTimeoutMs: number,
      label: string
    ): Promise<{ res: Response; cleanup: () => void } | { error: string }> => {
      const controller = new AbortController();
      let timedOutPhase: "headers" | "transfer" | null = null;
      let timeoutId = setTimeout(() => {
        timedOutPhase = "headers";
        controller.abort();
      }, headerTimeoutMs);
      const onParentAbort = () => controller.abort();
      signal?.addEventListener("abort", onParentAbort, { once: true });
      const cleanup = () => {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onParentAbort);
      };

      let res: Response;
      try {
        res = await fetch(targetUrl, { signal: controller.signal });
      } catch (err) {
        cleanup();
        if (timedOutPhase === "headers") {
          return { error: `${label} timed out after ${Math.round(headerTimeoutMs / 1000)}s` };
        }
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        const errMsg =
          err instanceof TypeError
            ? `${label} network/CORS error (${err.message})`
            : err instanceof Error
            ? `${label}: ${err.message}`
            : `${label} network error`;
        return { error: errMsg };
      }

      if (!res.ok) {
        const msg = await formatHttpError(res, label);
        cleanup();
        return { error: msg };
      }

      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.startsWith("text/html") || ct.startsWith("application/json")) {
        cleanup();
        return { error: `${label} returned non-audio content-type: ${ct}` };
      }

      // Headers valid: switch to 45s transfer timeout
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        timedOutPhase = "transfer";
        controller.abort();
      }, 45_000);
      const transferCleanup = () => {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onParentAbort);
      };
      console.log(
        `[Pulse Download] stage=headers id=${track.id} via=${label} status=${res.status} ms=${elapsedMs()} source=${res.headers.get("x-pulse-source") || "direct"}`
      );
      return { res, cleanup: transferCleanup };
    };

    const signJson = (await signRes.json()) as {
      url?: string;
      directUrl?: string;
      source?: string;
      mimeType?: string;
      warning?: string;
    };
    if (signJson.warning) {
      console.warn(`[Pulse Download] rapidapi fallback warning: ${signJson.warning}`);
    }
    fallbackMimeType = signJson.mimeType;
    if (!signJson.url) {
      throw new Error("Signed YouTube download URL was empty");
    }

    const errors: string[] = [];
    let winner: { res: Response; cleanup: () => void } | null = null;

    // 1. If RapidAPI returned directUrl, try direct iPhone fetch first (15s header timeout)
    if (signJson.source === "rapidapi" && signJson.directUrl) {
      const directAttempt = await tryFetchAudio(
        signJson.directUrl,
        15_000,
        "Direct CDN"
      );
      if ("res" in directAttempt) {
        winner = directAttempt;
      } else {
        errors.push(directAttempt.error);
        console.warn(`[Pulse Download] direct CDN failed, trying Vercel relay: ${directAttempt.error}`);
      }
    }

    // 2. Try same-origin Vercel relay URL (/api/music/relay) or signed Render URL
    if (!winner) {
      const relayLabel = signJson.source === "rapidapi" ? "Vercel relay" : "Render";
      const primaryAttempt = await tryFetchAudio(signJson.url, 25_000, relayLabel);
      if ("res" in primaryAttempt) {
        winner = primaryAttempt;
      } else {
        errors.push(primaryAttempt.error);
      }
    }

    // 3. If RapidAPI relay failed, make one fallback attempt via Render yt-dlp (?provider=render)
    if (!winner && signJson.source === "rapidapi") {
      console.warn(`[Pulse Download] Render relay failed, falling back to Render yt-dlp`);
      const renderSignRes = await fetch(
        `/api/music/stream?id=${encodeURIComponent(track.id)}&source=youtube&mode=download&sign=1&provider=render${songParams(track)}`,
        { signal }
      );
      if (renderSignRes.ok) {
        const renderJson = (await renderSignRes.json()) as { url?: string };
        if (renderJson.url) {
          const renderAttempt = await tryFetchAudio(renderJson.url, 25_000, "Render yt-dlp");
          if ("res" in renderAttempt) {
            winner = renderAttempt;
          } else {
            errors.push(renderAttempt.error);
          }
        }
      } else {
        errors.push(`Render signing failed (HTTP ${renderSignRes.status})`);
      }
    }

    if (!winner) {
      const combined = errors.join(" | ") || "YouTube download failed";
      console.error(`[Pulse Download] stage=error phase=headers ms=${elapsedMs()} ${combined}`);
      throw new Error(combined);
    }

    audioRes = winner.res;
    cleanupTimeout = winner.cleanup;
  } else {
    const savedStreamUrl = track.streamUrl320 || track.streamUrl;
    let remoteUrl: string | undefined;
    let fallbackUrl: string | undefined;
    const streamRes = await fetch(
      `/api/music/stream?id=${encodeURIComponent(track.id)}&source=${track.source}&mode=download${getDownloadQuality() === "saver" ? "&size=small" : ""}`,
      { signal }
    );
    if (streamRes.ok) {
      const streamJson = (await streamRes.json()) as {
        url?: string;
        directUrl?: string;
      };
      // Straight from Saavn; through Pulse's own server when that doesn't work
      remoteUrl = streamJson.directUrl ?? streamJson.url;
      fallbackUrl = streamJson.url;
    } else if (savedStreamUrl) {
      remoteUrl = savedStreamUrl;
    } else {
      const err = await streamRes.json().catch(() => ({}));
      throw new Error(
        String(err?.error || "Failed to get Saavn download stream")
      );
    }

    if (!remoteUrl) {
      remoteUrl = savedStreamUrl;
    }
    if (!remoteUrl) {
      throw new Error("Saavn download stream URL was empty");
    }
    audioRes = await fetchSaavnAudioWithFallback(
      remoteUrl,
      fallbackUrl || (savedStreamUrl !== remoteUrl ? savedStreamUrl : undefined),
      fetch,
      signal
    );
  }

  const contentLength = Number(audioRes.headers.get("content-length")) || 0;
  const rawContentType = (audioRes.headers.get("content-type") || "").toLowerCase();
  const contentType =
    rawContentType && rawContentType !== "application/octet-stream"
      ? rawContentType
      : fallbackMimeType || "audio/mp4";
  if (
    !rawContentType.startsWith("audio/") &&
    !rawContentType.startsWith("application/octet-stream") &&
    rawContentType !== ""
  ) {
    throw new Error(`Invalid audio response type: ${rawContentType}`);
  }

    onProgress?.(4);

    if (audioRes.body) {
      const reader = audioRes.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      let lastEmittedPct = 4;
      const bytesPerSecond = track.source === "youtube" ? 17_500 : getDownloadQuality() === "saver" ? 21_000 : 41_000;
      const estimatedBytes =
        contentLength > 0
          ? contentLength
          : Math.max(1_500_000, Math.round((track.duration > 0 ? track.duration : 210) * bytesPerSecond));
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          const pct = Math.min(
            95,
            Math.max(5, Math.round((received / estimatedBytes) * 90) + 5)
          );
          if (pct > lastEmittedPct) {
            lastEmittedPct = pct;
            onProgress?.(pct);
            onStatus?.(`Downloading ${pct}%`);
            if (track.source === "youtube" && pct - lastLoggedPct >= 25) {
              lastLoggedPct = pct;
              console.log(`[Pulse Download] stage=progress id=${track.id} pct=${pct}% ms=${elapsedMs()}`);
            }
          }
        }
      }
      if (contentLength > 0 && received !== contentLength) {
        throw new Error("Incomplete download — please retry");
      }
      audioBlob = new Blob(chunks as BlobPart[], { type: contentType });
    } else {
      onProgress?.(50);
      onStatus?.("Downloading 50%");
      audioBlob = await audioRes.blob();
      if (contentLength > 0 && audioBlob.size !== contentLength) {
        throw new Error("Incomplete download — please retry");
      }
    }
    onProgress?.(98);
    onStatus?.("Saving offline...");
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError" && signal && !signal.aborted) {
      const msg = "Download transfer timed out after 45s";
      console.error(`[Pulse Download] stage=error phase=transfer ms=${elapsedMs()} ${msg}`);
      throw new Error(msg);
    }
    throw err;
  } finally {
    cleanupTimeout?.();
    onStatus?.("");
  }

  if (audioBlob.size <= 10_000) {
    throw new Error("Downloaded audio was too small or empty");
  }
  if (track.source === "youtube") {
    console.log(`[Pulse Download] stage=saved id=${track.id} bytes=${audioBlob.size} ms=${elapsedMs()}`);
  }

  let artworkBlob: Blob | null = null;
  let artworkMimeType: string | undefined;
  if (track.image || (track.source === "youtube" && track.id)) {
    const fetchedArt = await fetchHdArtworkBlobWithFallback(
      track.image,
      track,
      signal
    );
    if (fetchedArt) {
      artworkBlob = fetchedArt.blob;
      artworkMimeType = fetchedArt.mimeType;
    }
  }

  const sizeBytes = audioBlob.size + (artworkBlob?.size ?? 0);
  const downloadedAt = Date.now();
  await runWithQuotaGuard(async () => {
    await db.transaction("rw", db.offlineDownloads, db.offlineMeta, async () => {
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
        ...(artworkMimeType ? { artworkMimeType } : {}),
        sizeBytes,
        downloadedAt,
      });
      await db.offlineMeta.put({
        id: track.id,
        source: track.source,
        title: track.title,
        artist: track.artist,
        album: track.album,
        image: track.image,
        duration: track.duration,
        sizeBytes,
        downloadedAt,
      });
    });
  });

  onProgress?.(100);
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    void fetchTrackLyrics(track).catch(() => {});
  }
  return { usedSaavnFallback: false };
}

export {
  isQuotaExceededError,
  QuotaExceededStorageError,
  STORAGE_FULL_MESSAGE,
} from "./offline-quota";
export { shouldDeleteOfflineTrack } from "./offline-refcount";
