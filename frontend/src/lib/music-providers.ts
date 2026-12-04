import { isStrictTrackMatch, normalizeTrackText } from "./matcher";
import type { Track } from "./types";

const SAAVN_BASE = "https://saavn.sumit.co/api";

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

interface SaavnImage {
  quality?: string;
  url?: string;
}

interface SaavnDownloadUrl {
  quality?: string;
  url?: string;
}

interface SaavnArtist {
  name?: string;
}

interface SaavnSong {
  id?: string;
  name?: string;
  title?: string;
  duration?: number | string;
  album?: { name?: string };
  artists?: { primary?: SaavnArtist[] };
  primaryArtists?: string;
  image?: SaavnImage[] | string;
  downloadUrl?: SaavnDownloadUrl[];
}

function pickSaavnImage(image: SaavnSong["image"]): string {
  if (typeof image === "string") return image;
  if (Array.isArray(image) && image.length > 0) {
    const preferred =
      image.find((i) => i.quality === "500x500") ??
      image[image.length - 1];
    if (preferred?.url) return preferred.url;
  }
  return "";
}

function pickSaavnDownloadUrl(
  urls: SaavnSong["downloadUrl"],
  preferredQuality: "160kbps" | "320kbps" = "160kbps"
): string | undefined {
  if (!Array.isArray(urls) || urls.length === 0) return undefined;
  if (preferredQuality === "160kbps") {
    return (
      urls.find((u) => u.quality === "160kbps")?.url ??
      urls.find((u) => u.quality === "320kbps")?.url ??
      urls[urls.length - 1]?.url
    );
  }
  return (
    urls.find((u) => u.quality === "320kbps")?.url ??
    urls.find((u) => u.quality === "160kbps")?.url ??
    urls[urls.length - 1]?.url
  );
}

function mapSaavnSong(song: SaavnSong): Track | null {
  if (!song.id) return null;
  const primaryArtists = song.artists?.primary
    ?.map((a) => a.name)
    .filter(Boolean)
    .join(", ");
  const artist = decodeHtml(
    primaryArtists || song.primaryArtists || "Unknown Artist"
  );
  const title = decodeHtml(song.name || song.title || "Untitled");
  const album = decodeHtml(song.album?.name || "Single");
  const duration = Number(song.duration) || 0;

  const streamUrl160 = pickSaavnDownloadUrl(song.downloadUrl, "160kbps");
  const streamUrl320 = pickSaavnDownloadUrl(song.downloadUrl, "320kbps");

  return {
    id: song.id,
    source: "saavn",
    title,
    artist,
    album,
    image: pickSaavnImage(song.image),
    duration,
    streamUrl: streamUrl160 ?? streamUrl320,
    streamUrl160,
    streamUrl320,
  };
}

export async function searchSaavn(query: string, limit = 20): Promise<Track[]> {
  const res = await fetch(
    `${SAAVN_BASE}/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    }
  );
  if (!res.ok) {
    throw new Error(`Saavn search failed (${res.status})`);
  }
  const json = await res.json();
  const results: SaavnSong[] = json?.data?.results ?? [];
  return results.map(mapSaavnSong).filter((t): t is Track => t !== null);
}

export async function getSaavnStream(
  id: string,
  quality: "160kbps" | "320kbps" = "160kbps"
): Promise<string> {
  const res = await fetch(`${SAAVN_BASE}/songs/${encodeURIComponent(id)}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Saavn stream lookup failed (${res.status})`);
  }
  const json = await res.json();
  const song: SaavnSong | undefined = Array.isArray(json?.data)
    ? json.data[0]
    : json?.data;
  const url = pickSaavnDownloadUrl(song?.downloadUrl, quality);
  if (!url) {
    throw new Error("No playable Saavn audio URL found");
  }
  return url;
}

export async function getSaavnRelated(id: string, limit = 15): Promise<Track[]> {
  const res = await fetch(
    `${SAAVN_BASE}/songs/${encodeURIComponent(id)}/suggestions?limit=${limit}`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    }
  );
  if (!res.ok) {
    throw new Error(`Saavn related lookup failed (${res.status})`);
  }
  const json = await res.json();
  const items: SaavnSong[] = Array.isArray(json?.data) ? json.data : [];
  return items.map(mapSaavnSong).filter((t): t is Track => t !== null);
}

// --- YouTube (FastAPI yt-dlp Backend via YTDLP_BACKEND_URL) ---

function getBackendConfig(): { url: string; headers: HeadersInit } {
  const url = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "") || "";
  if (!url) {
    throw new Error("YouTube backend (YTDLP_BACKEND_URL) is not configured");
  }
  const secret = process.env.PULSE_API_SECRET || "";
  const headers: HeadersInit = { Accept: "application/json" };
  if (secret) {
    headers["X-Pulse-Secret"] = secret;
  }
  return { url, headers };
}

export { isStrictTrackMatch, normalizeTrackText };

export async function findStrictSaavnTrack(
  title: string,
  artist: string,
  durationSeconds: number
): Promise<Track | null> {
  const normTitle = normalizeTrackText(title);
  const normArtist = normalizeTrackText(artist);
  if (!normTitle) return null;

  const query = [normTitle, normArtist].filter(Boolean).join(" ").trim();
  const candidates = await searchSaavn(query, 6);

  for (const c of candidates) {
    if (!isStrictTrackMatch(c, title, artist, durationSeconds)) continue;
    if (c.streamUrl160 || c.streamUrl) return c;
  }
  return null;
}

export async function findStrictSaavnMatch(
  title: string,
  artist: string,
  durationSeconds: number,
  quality: "160kbps" | "320kbps" = "160kbps"
): Promise<string | null> {
  const c = await findStrictSaavnTrack(title, artist, durationSeconds);
  if (!c) return null;
  return (
    (quality === "320kbps"
      ? c.streamUrl320 || c.streamUrl
      : c.streamUrl160 || c.streamUrl) || null
  );
}

export async function findStrictYouTubeTrack(
  title: string,
  artist: string,
  durationSeconds: number
): Promise<Track | null> {
  const normTitle = normalizeTrackText(title);
  const normArtist = normalizeTrackText(artist);
  if (!normTitle) return null;

  const query = [normArtist, normTitle].filter(Boolean).join(" ").trim();
  const candidates = await searchYouTube(query, "music_songs");
  for (const c of candidates) {
    if (isStrictTrackMatch(c, title, artist, durationSeconds)) {
      return c;
    }
  }
  return null;
}

function parseDurationString(val?: string | number): number {
  if (typeof val === "number") return val;
  if (!val) return 0;
  const parts = val.split(":").map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function extractYouTubeUrlId(input: string): string | null {
  const trimmed = input.trim();
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      const v = url.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split("/").filter(Boolean);
      if (
        (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") &&
        parts[1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    // Not a URL
  }
  return null;
}

export async function getYouTubeTrackById(videoId: string): Promise<Track> {
  const res = await fetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`,
    {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    }
  );
  if (!res.ok) {
    throw new Error(`YouTube lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
  };
  return {
    id: videoId,
    source: "youtube",
    title: data.title || "YouTube Track",
    artist: data.author_name || "YouTube",
    album: "YouTube",
    image:
      data.thumbnail_url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration: 0,
  };
}

const PIPED_FALLBACK_INSTANCES = [
  "https://api.piped.private.coffee",
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.moomoo.me",
];

async function fetchPipedSearchFallback<T>(path: string): Promise<T> {
  const attempts = PIPED_FALLBACK_INSTANCES.map(async (base) => {
    const res = await fetch(`${base}${path}`, {
      headers: { Accept: "application/json", "User-Agent": "PulsePWA/1.0" },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`${base} returned ${res.status}`);
    return (await res.json()) as T;
  });
  return Promise.any(attempts);
}

function extractPipedVideoId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  const match = urlOrId.match(/[?&]v=([^&]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
  return null;
}

export async function searchYouTube(
  query: string,
  filter: "music_songs" | "videos" = "music_songs"
): Promise<Track[]> {
  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "") || "";
  if (backendUrl) {
    const { headers } = getBackendConfig();
    const mode = filter === "videos" ? "video" : "music";
    let res: Response;
    try {
      res = await fetch(
        `${backendUrl}/api/search?q=${encodeURIComponent(query)}&mode=${mode}`,
        {
          headers,
          signal: AbortSignal.timeout(10000),
          cache: "no-store",
        }
      );
    } catch {
      throw new Error("YouTube backend unreachable");
    }
    if (!res.ok) {
      throw new Error("YouTube backend unreachable");
    }
    const json = await res.json();
    const results = (json?.results ?? []) as Array<{
      video_id: string;
      title: string;
      artist: string;
      thumbnail: string;
      duration: string | number;
    }>;
    return results.map((r) => ({
      id: r.video_id,
      source: "youtube" as const,
      title: r.title,
      artist: r.artist,
      album: "YouTube",
      image: r.thumbnail,
      duration: parseDurationString(r.duration),
    }));
  }

  // Fallback to Piped search when YTDLP_BACKEND_URL is not configured
  const data = await fetchPipedSearchFallback<{
    items?: Array<{
      url?: string;
      title?: string;
      uploaderName?: string;
      thumbnail?: string;
      duration?: number;
    }>;
  }>(`/search?q=${encodeURIComponent(query)}&filter=${filter}`);

  return (data.items ?? [])
    .map((item): Track | null => {
      const vid = extractPipedVideoId(item.url);
      if (!vid) return null;
      return {
        id: vid,
        source: "youtube" as const,
        title: item.title || "Untitled",
        artist: item.uploaderName || "YouTube",
        album: "YouTube",
        image: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        duration: Number(item.duration) || 0,
      };
    })
    .filter((t): t is Track => t !== null)
    .slice(0, 20);
}

export interface PipedAudioStream {
  url?: string;
  mimeType?: string;
  bitrate?: number;
}

export function selectBestPipedAudioStream(
  audioStreams?: PipedAudioStream[]
): string {
  const streams = audioStreams ?? [];
  const mp4Streams = streams
    .filter(
      (s) =>
        Boolean(s.url) &&
        typeof s.mimeType === "string" &&
        s.mimeType.toLowerCase().includes("audio/mp4")
    )
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

  const best = mp4Streams[0];
  if (!best?.url) {
    throw new Error("No iOS-compatible audio/mp4 stream found on Piped");
  }
  return best.url;
}

/**
 * YouTube playback fallback order:
 * 1. FastAPI yt-dlp backend (/api/audio/{videoId} via /api/proxy-audio) if YTDLP_BACKEND_URL is set
 * 2. Piped /streams/{id} (highest-bitrate audio/mp4 for iOS Safari)
 * 3. Strict Saavn match (handled in /api/music/stream when getYouTubeStream throws)
 * 4. Hidden in-app YouTube iframe player (last resort in page.tsx)
 */
export async function getYouTubeStream(videoId: string): Promise<string> {
  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "") || "";
  if (backendUrl) {
    try {
      const { headers } = getBackendConfig();
      const res = await fetch(
        `${backendUrl}/api/stream/${encodeURIComponent(videoId)}`,
        {
          headers,
          signal: AbortSignal.timeout(5000),
          cache: "no-store",
        }
      );
      if (res.ok) {
        return `/api/proxy-audio?url=${encodeURIComponent(
          `${backendUrl}/api/audio/${encodeURIComponent(videoId)}`
        )}`;
      }
    } catch {
      // Backend failed — fall through to Piped before giving up
    }
  }

  const data = await fetchPipedSearchFallback<{
    audioStreams?: PipedAudioStream[];
  }>(`/streams/${encodeURIComponent(videoId)}`);

  return selectBestPipedAudioStream(data.audioStreams);
}

export async function getYouTubeRelated(videoId: string): Promise<Track[]> {
  const backendUrl = process.env.YTDLP_BACKEND_URL?.replace(/\/+$/, "") || "";
  if (backendUrl) {
    try {
      const { headers } = getBackendConfig();
      const res = await fetch(
        `${backendUrl}/api/radio/${encodeURIComponent(videoId)}`,
        {
          headers,
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
        }
      );
      if (res.ok) {
        const json = await res.json();
        const tracks = (json?.tracks ?? []) as Array<{
          video_id: string;
          title: string;
          artist: string;
          thumbnail: string;
          duration: string | number;
        }>;
        return tracks.slice(0, 15).map((r) => ({
          id: r.video_id,
          source: "youtube" as const,
          title: r.title,
          artist: r.artist,
          album: "YouTube",
          image: r.thumbnail,
          duration: parseDurationString(r.duration),
        }));
      }
    } catch {
      // Fall through to Piped relatedStreams
    }
  }

  try {
    const data = await fetchPipedSearchFallback<{
      relatedStreams?: Array<{
        url?: string;
        title?: string;
        uploaderName?: string;
        thumbnail?: string;
        duration?: number;
      }>;
    }>(`/streams/${encodeURIComponent(videoId)}`);

    return (data.relatedStreams ?? [])
      .map((item): Track | null => {
        const vid = extractPipedVideoId(item.url);
        if (!vid || vid === videoId) return null;
        return {
          id: vid,
          source: "youtube" as const,
          title: item.title || "Untitled",
          artist: item.uploaderName || "YouTube",
          album: "YouTube",
          image: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          duration: Number(item.duration) || 0,
        };
      })
      .filter((t): t is Track => t !== null)
      .slice(0, 15);
  } catch {
    return [];
  }
}
