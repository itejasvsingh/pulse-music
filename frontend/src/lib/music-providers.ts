import { isStrictTrackMatch, normalizeTrackText } from "./matcher.ts";
import { selectBestPipedAudioStream, type PipedAudioStream } from "./piped.ts";
import type { Track } from "./types.ts";
import { ytMusic } from "./ytmusic-client.ts";

const SAAVN_BASE = "https://saavn.sumit.co/api";
const JIOSAAVN_OFFICIAL_API = "https://www.jiosaavn.com/api.php";
const JIOSAAVN_HEADERS = {
  Accept: "application/json",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

export function decodeHtml(str: string): string {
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

export interface SaavnSong {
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

export function mapSaavnSong(song: SaavnSong): Track | null {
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

interface OfficialSaavnSong {
  id?: string;
  song?: string;
  title?: string;
  album?: string;
  primary_artists?: string;
  singers?: string;
  music?: string;
  image?: string;
  duration?: number | string;
  encrypted_media_url?: string;
  "320kbps"?: string | boolean;
}

export function mapOfficialSaavnSong(song: OfficialSaavnSong): Track | null {
  if (!song.id) return null;
  const artist = decodeHtml(
    song.primary_artists || song.singers || song.music || "Unknown Artist"
  );
  const title = decodeHtml(song.song || song.title || "Untitled");
  const album = decodeHtml(song.album || "Single");
  const duration = Number(song.duration) || 0;
  const image = (song.image || "").replace(
    /-(?:50x50|150x150)\./i,
    "-500x500."
  );

  return {
    id: song.id,
    source: "saavn",
    title,
    artist,
    album,
    image,
    duration,
  };
}

export async function searchSaavn(
  query: string,
  limit = 20,
  options: { reportTransientFailures?: boolean } = {}
): Promise<Track[]> {
  let primaryTransientFailure = false;
  /** The main API worked and knows no such song, so a failing backup is not an error. */
  let nothingFound = false;
  try {
    const res = await fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&q=${encodeURIComponent(query)}&n=${limit}`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (
      options.reportTransientFailures &&
      (!res.ok && (res.status === 429 || res.status >= 500))
    ) {
      primaryTransientFailure = true;
    }
    if (res.ok) {
      const json = (await res.json()) as { results?: OfficialSaavnSong[] };
      const results = Array.isArray(json?.results) ? json.results : [];
      const mapped = results
        .map(mapOfficialSaavnSong)
        .filter((t): t is Track => t !== null);
      if (mapped.length > 0) return mapped;
      nothingFound = Array.isArray(json?.results) && results.length === 0;
    }
  } catch (error) {
    if (
      options.reportTransientFailures &&
      (error instanceof TypeError ||
        (error instanceof Error &&
          /timeout|temporar|network|fetch failed/i.test(error.message)))
    ) {
      primaryTransientFailure = true;
    }
  }

  let res: Response;
  try {
    res = await fetch(
      `${SAAVN_BASE}/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
  } catch (error) {
    if (primaryTransientFailure) {
      throw new Error("Saavn search temporarily unavailable");
    }
    if (nothingFound) return [];
    throw error;
  }
  if (!res.ok) {
    if (primaryTransientFailure) {
      throw new Error("Saavn search temporarily unavailable");
    }
    if (nothingFound) return [];
    throw new Error(`Saavn search failed (${res.status})`);
  }
  const json = await res.json();
  const results: SaavnSong[] = json?.data?.results ?? [];
  const tracks = results
    .map(mapSaavnSong)
    .filter((t): t is Track => t !== null);
  if (primaryTransientFailure && tracks.length === 0) {
    throw new Error("Saavn search temporarily unavailable");
  }
  return tracks;
}

export async function getSaavnStream(
  id: string,
  quality: "160kbps" | "320kbps" = "160kbps"
): Promise<string> {
  try {
    const detailsRes = await fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=song.getDetails&cc=in&_marker=0&_format=json&pids=${encodeURIComponent(id)}`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (detailsRes.ok) {
      const detailsJson = (await detailsRes.json()) as Record<
        string,
        OfficialSaavnSong
      > & { songs?: OfficialSaavnSong[] };
      const song = detailsJson?.[id] ?? detailsJson?.songs?.[0];
      const encUrl = song?.encrypted_media_url;
      if (encUrl) {
        const bitrate =
          quality === "320kbps" && String(song?.["320kbps"]) === "true"
            ? 320
            : 128;
        const authRes = await fetch(
          `${JIOSAAVN_OFFICIAL_API}?__call=song.generateAuthToken&url=${encodeURIComponent(encUrl)}&bitrate=${bitrate}&api_version=4&_format=json&ctx=web6dot0&_marker=0`,
          {
            headers: JIOSAAVN_HEADERS,
            signal: AbortSignal.timeout(8000),
            cache: "no-store",
          }
        );
        if (authRes.ok) {
          const authJson = (await authRes.json()) as { auth_url?: string };
          if (authJson?.auth_url) {
            return authJson.auth_url.replace(
              /^https:\/\/web\.saavncdn\.com\//i,
              "https://aac.saavncdn.com/"
            );
          }
        }
      }
    }
  } catch {
    // Fall back to legacy Saavn mirror below
  }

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
  try {
    const res = await fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=reco.getreco&pid=${encodeURIComponent(id)}&_format=json&_marker=0&cc=in`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (res.ok) {
      const json = (await res.json()) as
        | OfficialSaavnSong[]
        | Record<string, OfficialSaavnSong[]>;
      const items = Array.isArray(json)
        ? json
        : Array.isArray(json?.[id])
          ? json[id]
          : Object.values(json || {}).flat();
      const mapped = items
        .slice(0, limit)
        .map(mapOfficialSaavnSong)
        .filter((t): t is Track => t !== null);
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall back to legacy Saavn mirror below
  }

  try {
    const detailsRes = await fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=song.getDetails&cc=in&_marker=0&_format=json&pids=${encodeURIComponent(id)}`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (detailsRes.ok) {
      const detailsJson = (await detailsRes.json()) as Record<
        string,
        OfficialSaavnSong
      > & { songs?: OfficialSaavnSong[] };
      const song = detailsJson?.[id] ?? detailsJson?.songs?.[0];
      const artistQuery = decodeHtml(
        song?.primary_artists || song?.singers || song?.music || song?.song || ""
      ).trim();
      if (artistQuery) {
        const similar = await searchSaavn(artistQuery, limit + 1);
        const filtered = similar.filter((t) => t.id !== id).slice(0, limit);
        if (filtered.length > 0) return filtered;
      }
    }
  } catch {
    // Fall through to legacy mirror
  }

  try {
    const res = await fetch(
      `${SAAVN_BASE}/songs/${encodeURIComponent(id)}/suggestions?limit=${limit}`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }
    );
    if (!res.ok) return [];
    const json = await res.json();
    const items: SaavnSong[] = Array.isArray(json?.data) ? json.data : [];
    return items.map(mapSaavnSong).filter((t): t is Track => t !== null);
  } catch {
    return [];
  }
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

export async function findStrictFreeYouTubeTrack(
  title: string,
  artist: string,
  durationSeconds: number
): Promise<Track | null> {
  const normTitle = normalizeTrackText(title);
  const normArtist = normalizeTrackText(artist);
  if (!normTitle) return null;

  const query = [normArtist, normTitle].filter(Boolean).join(" ").trim();
  const candidates = await searchPipedYouTube(query, "music_songs", 4000);
  for (const c of candidates) {
    if (isStrictTrackMatch(c, title, artist, durationSeconds)) {
      return c;
    }
  }
  return null;
}

export function extractYouTubeUrlId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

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

// Verified working 2026-12-05: private.coffee, ducks.party. Public Piped instances get blocked often; re-check if YouTube search returns nothing.
const PIPED_FALLBACK_INSTANCES = [
  "https://api.piped.private.coffee",
  "https://pipedapi.ducks.party",
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.moomoo.me",
];

async function fetchPipedSearchFallback<T>(
  path: string,
  timeoutMs = 4000
): Promise<T> {
  const attempts = PIPED_FALLBACK_INSTANCES.map(async (base) => {
    const res = await fetch(`${base}${path}`, {
      headers: { Accept: "application/json", "User-Agent": "PulsePWA/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`${base} returned ${res.status}`);
    return (await res.json()) as T;
  });
  return Promise.any(attempts);
}

function extractPipedVideoId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  const youtubeUrlId = extractYouTubeUrlId(urlOrId);
  if (youtubeUrlId) return youtubeUrlId;
  const match = urlOrId.match(/[?&]v=([^&]+)/);
  if (match?.[1] && /^[a-zA-Z0-9_-]{11}$/.test(match[1])) return match[1];
  if (/^[a-zA-Z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
  return null;
}

const RAPIDAPI3_SEARCH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RAPIDAPI3_SEARCH_CACHE_MAX_ENTRIES = 400;
const rapidApi3SearchCache = new Map<
  string,
  { tracks: Track[]; expiresAt: number }
>();

export function clearRapidApiSearchCache(): void {
  rapidApi3SearchCache.clear();
}

function getRapidApi3Config(): { host: string; key: string } | null {
  const host = process.env.RAPIDAPI3_HOST?.trim() ?? "";
  const key = process.env.RAPIDAPI3_KEY?.trim() ?? "";
  if (!host || !key) return null;
  return { host, key };
}

function parseDurationSeconds(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      return Math.round(Number(trimmed));
    }
    const parts = trimmed.split(":").map((p) => Number(p));
    if (parts.length >= 2 && parts.length <= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
      return parts.reduce((acc, part) => acc * 60 + part, 0);
    }
  }
  return 0;
}

interface RapidApiYtMusicItem {
  videoId?: string;
  id?: string;
  url?: string;
  title?: string;
  name?: string;
  artist?: string | { name?: string };
  artists?: Array<string | { name?: string }>;
  author?: string;
  uploaderName?: string;
  album?: string | { name?: string };
  thumbnail?: string | { url?: string };
  thumbnails?: Array<string | { url?: string }>;
  image?: string;
  duration?: number | string;
  duration_seconds?: number;
}

function pickRapidApiImage(item: RapidApiYtMusicItem, videoId: string): string {
  if (typeof item.thumbnail === "string" && item.thumbnail) return item.thumbnail;
  if (item.thumbnail && typeof item.thumbnail === "object" && item.thumbnail.url) {
    return item.thumbnail.url;
  }
  if (Array.isArray(item.thumbnails) && item.thumbnails.length > 0) {
    const last = item.thumbnails[item.thumbnails.length - 1];
    if (typeof last === "string" && last) return last;
    if (last && typeof last === "object" && last.url) return last.url;
  }
  if (typeof item.image === "string" && item.image) return item.image;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function pickRapidApiArtist(item: RapidApiYtMusicItem): string {
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    const names = item.artists
      .map((a) => (typeof a === "string" ? a : a?.name))
      .filter((n): n is string => Boolean(n && n.trim()));
    if (names.length > 0) return decodeHtml(names.join(", "));
  }
  if (typeof item.artist === "string" && item.artist.trim()) {
    return decodeHtml(item.artist.trim());
  }
  if (item.artist && typeof item.artist === "object" && item.artist.name?.trim()) {
    return decodeHtml(item.artist.name.trim());
  }
  if (typeof item.author === "string" && item.author.trim()) {
    return decodeHtml(item.author.trim());
  }
  if (typeof item.uploaderName === "string" && item.uploaderName.trim()) {
    return decodeHtml(item.uploaderName.trim());
  }
  return "YouTube";
}

function pickRapidApiAlbum(item: RapidApiYtMusicItem): string {
  if (typeof item.album === "string" && item.album.trim()) {
    return decodeHtml(item.album.trim());
  }
  if (item.album && typeof item.album === "object" && item.album.name?.trim()) {
    return decodeHtml(item.album.name.trim());
  }
  return "YouTube";
}

function mapRapidApiYtMusicItem(item: RapidApiYtMusicItem): Track | null {
  const vid =
    extractPipedVideoId(item.videoId) ??
    extractPipedVideoId(item.id) ??
    extractPipedVideoId(item.url);
  if (!vid) return null;

  return {
    id: vid,
    source: "youtube",
    title: decodeHtml((item.title || item.name || "Untitled").trim()),
    artist: pickRapidApiArtist(item),
    album: pickRapidApiAlbum(item),
    image: pickRapidApiImage(item, vid),
    duration: parseDurationSeconds(item.duration_seconds ?? item.duration),
  };
}

export async function searchYouTubeMusicRapidAPI(
  query: string,
  filter: "music_songs" | "videos" = "music_songs"
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const config = getRapidApi3Config();
  if (!config) return [];

  const cacheKey = `${filter}:${trimmed.toLowerCase()}`;
  const now = Date.now();
  const cached = rapidApi3SearchCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.tracks;
  }
  if (cached) {
    rapidApi3SearchCache.delete(cacheKey);
  }

  const type = filter === "videos" ? "video" : "song";
  const headers = {
    Accept: "application/json",
    "x-rapidapi-host": config.host,
    "x-rapidapi-key": config.key,
  };

  let res = await fetch(
    `https://${config.host}/search?q=${encodeURIComponent(trimmed)}&type=${type}`,
    {
      headers,
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    }
  );
  if (res.status === 400 || res.status === 422) {
    res = await fetch(
      `https://${config.host}/search?query=${encodeURIComponent(trimmed)}&type=${type}`,
      {
        headers,
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      }
    );
  }
  if (!res.ok) {
    throw new Error(`RapidAPI YouTube Music search failed (${res.status})`);
  }

  const json = (await res.json()) as
    | RapidApiYtMusicItem[]
    | {
        results?: RapidApiYtMusicItem[];
        items?: RapidApiYtMusicItem[];
        songs?: RapidApiYtMusicItem[];
        tracks?: RapidApiYtMusicItem[];
        data?: RapidApiYtMusicItem[] | { results?: RapidApiYtMusicItem[]; items?: RapidApiYtMusicItem[] };
      };

  const rawList: RapidApiYtMusicItem[] = Array.isArray(json)
    ? json
    : json.results ??
      json.items ??
      json.songs ??
      json.tracks ??
      (Array.isArray(json.data)
        ? json.data
        : json.data?.results ?? json.data?.items ?? []);

  const tracks = rawList
    .map(mapRapidApiYtMusicItem)
    .filter((t): t is Track => t !== null)
    .slice(0, 20);

  for (const [k, v] of rapidApi3SearchCache) {
    if (now >= v.expiresAt) rapidApi3SearchCache.delete(k);
  }
  if (rapidApi3SearchCache.size >= RAPIDAPI3_SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = rapidApi3SearchCache.keys().next().value;
    if (oldestKey !== undefined) {
      rapidApi3SearchCache.delete(oldestKey);
    }
  }
  rapidApi3SearchCache.set(cacheKey, {
    tracks,
    expiresAt: now + RAPIDAPI3_SEARCH_CACHE_TTL_MS,
  });

  return tracks;
}

interface PipedSearchItem {
  url?: string;
  videoId?: string;
  id?: string;
  title?: string;
  uploaderName?: string;
  thumbnail?: string;
  duration?: number;
}

async function searchPipedYouTube(
  query: string,
  filter: "music_songs" | "videos",
  timeoutMs: number
): Promise<Track[]> {
  const data = await fetchPipedSearchFallback<{ items?: PipedSearchItem[] }>(
    `/search?q=${encodeURIComponent(query)}&filter=${filter}`,
    timeoutMs
  );

  return (data.items ?? [])
    .map((item): Track | null => {
      const videoId =
        extractPipedVideoId(item.url) ??
        extractPipedVideoId(item.videoId) ??
        extractPipedVideoId(item.id);
      if (!videoId) return null;
      return {
        id: videoId,
        source: "youtube",
        title: item.title || "Untitled",
        artist: item.uploaderName || "YouTube",
        album: "YouTube",
        image:
          item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        duration: Number(item.duration) || 0,
      };
    })
    .filter((track): track is Track => track !== null)
    .slice(0, 20);
}

function getMatchingSearchTerms(query: string): string[] {
  return normalizeTrackText(query)
    .split(" ")
    .filter((term) => term.length > 1 || /^\d+$/.test(term));
}

function matchesSearchTerms(track: Track, terms: string[]): boolean {
  const trackText = ` ${normalizeTrackText(`${track.title} ${track.artist}`)} `;
  return terms.every((term) => trackText.includes(` ${term} `));
}

function mergeYouTubeSearchResults(
  matchingMusic: Track[],
  videoResults: Track[],
  otherMusic: Track[]
): Track[] {
  const seen = new Set<string>();
  const merged: Track[] = [];

  for (const track of [...matchingMusic, ...videoResults, ...otherMusic]) {
    if (seen.has(track.id)) continue;
    seen.add(track.id);
    merged.push(track);
    if (merged.length === 20) break;
  }

  return merged;
}

async function searchYouTubeWithFilter(
  query: string,
  filter: "music_songs" | "videos"
): Promise<Track[]> {
  const hasRapidApi3 = Boolean(getRapidApi3Config());

  // YouTube Music directly first: public Piped instances are usually down.
  try {
    const tracks = await ytMusic.search(query, filter, 2500);
    if (tracks.length > 0) return tracks;
  } catch (err) {
    console.warn("YouTube Music search failed, trying Piped", err);
  }

  try {
    const pipedTracks = await searchPipedYouTube(
      query,
      filter,
      hasRapidApi3 ? 2000 : 4000
    );
    if (pipedTracks.length > 0) {
      return pipedTracks;
    }
  } catch (pipedErr) {
    if (!hasRapidApi3) throw pipedErr;
  }

  if (hasRapidApi3) {
    return searchYouTubeMusicRapidAPI(query, filter);
  }

  return [];
}

export async function searchYouTube(
  query: string,
  filter: "music_songs" | "videos" = "music_songs"
): Promise<Track[]> {
  const musicTracks = await searchYouTubeWithFilter(query, filter);
  if (filter !== "music_songs") return musicTracks;

  const terms = getMatchingSearchTerms(query);
  const matchingMusic = musicTracks.filter((track) =>
    matchesSearchTerms(track, terms)
  );
  if (terms.length === 0 || matchingMusic.length >= 3) return musicTracks;

  try {
    const videoResults = await ytMusic
      .search(query, "videos", 2000)
      .catch(() => [] as Track[])
      .then((tracks) =>
        tracks.length > 0 ? tracks : searchPipedYouTube(query, "videos", 2000)
      );
    return mergeYouTubeSearchResults(
      matchingMusic,
      videoResults,
      musicTracks.filter((track) => !matchesSearchTerms(track, terms))
    );
  } catch (error) {
    console.warn("Standard YouTube video search failed", error);
    return musicTracks;
  }
}

export { selectBestPipedAudioStream, type PipedAudioStream };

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
  try {
    const tracks = await ytMusic.related(videoId);
    if (tracks.length > 0) return tracks;
  } catch (err) {
    console.warn("YouTube Music related lookup failed, trying Piped", err);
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

export interface ImportedPlaylistItem {
  id?: string;
  title: string;
  artist: string;
  duration: number;
  image?: string;
}

export async function getYouTubePlaylistMetadata(
  playlistId: string
): Promise<{ name: string; tracks: ImportedPlaylistItem[] }> {
  const data = await fetchPipedSearchFallback<{
    name?: string;
    relatedStreams?: Array<{
      url?: string;
      title?: string;
      uploaderName?: string;
      thumbnail?: string;
      duration?: number;
    }>;
  }>(`/playlists/${encodeURIComponent(playlistId)}`);

  const rawItems = data.relatedStreams ?? [];
  const tracks: ImportedPlaylistItem[] = rawItems
    .filter((item) => Boolean(item.title))
    .map((item) => ({
      id: extractPipedVideoId(item.url) ?? undefined,
      title: item.title || "Untitled",
      artist: (item.uploaderName || "YouTube").replace(/\s*-\s*Topic$/i, ""),
      duration: Number(item.duration) || 0,
      image: item.thumbnail,
    }));

  return {
    name: data.name?.trim() || "Imported YouTube Playlist",
    tracks,
  };
}
