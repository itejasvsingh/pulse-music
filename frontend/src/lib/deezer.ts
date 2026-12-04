import type {
  DeezerAlbum,
  DeezerArtist,
  DeezerGenre,
  DeezerTrack,
} from "./types";

const DEEZER_BASE = "https://api.deezer.com";
export const GLOBAL_TOP_50_PLAYLIST_ID = "3155776842";
export const INDIA_CHART_PLAYLIST_ID = "8785334162";

const CACHE_TTL_MS = 30 * 60 * 1000;
const responseCache = new Map<string, { data: unknown; expiresAt: number }>();

async function fetchDeezerCached<T>(path: string): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(path);
  if (cached && now < cached.expiresAt) {
    return cached.data as T;
  }

  try {
    const res = await fetch(`${DEEZER_BASE}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Deezer returned ${res.status}`);
    }
    const json = (await res.json()) as T & { error?: unknown };
    if (json && typeof json === "object" && "error" in json && json.error) {
      throw new Error("Deezer API throttled or returned error");
    }
    responseCache.set(path, { data: json, expiresAt: now + CACHE_TTL_MS });
    return json;
  } catch (err) {
    // Return last cached data on throttling, timeouts, or errors
    if (cached) {
      return cached.data as T;
    }
    throw err;
  }
}

interface RawDeezerTrack {
  id?: number | string;
  title?: string;
  duration?: number;
  artist?: { id?: number | string; name?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
}

function mapDeezerTrack(t: RawDeezerTrack): DeezerTrack | null {
  if (!t.id || !t.title) return null;
  return {
    deezerId: String(t.id),
    title: t.title,
    artist: t.artist?.name || "Unknown Artist",
    artistId: t.artist?.id ? String(t.artist.id) : "",
    album: t.album?.title || "",
    image: t.album?.cover_big || t.album?.cover_medium || "",
    duration: Number(t.duration) || 0,
  };
}

export async function getHomeFeed(): Promise<{
  globalTop50: DeezerTrack[];
  indiaChart: DeezerTrack[];
  genres: DeezerGenre[];
  trendingArtists: DeezerArtist[];
  stale: boolean;
}> {
  const [globalRes, indiaRes, genreRes, artistRes] = await Promise.allSettled([
    fetchDeezerCached<{ data?: RawDeezerTrack[] }>(
      `/playlist/${GLOBAL_TOP_50_PLAYLIST_ID}/tracks?limit=50`
    ),
    fetchDeezerCached<{ data?: RawDeezerTrack[] }>(
      `/playlist/${INDIA_CHART_PLAYLIST_ID}/tracks?limit=25`
    ),
    fetchDeezerCached<{
      data?: Array<{ id?: number; name?: string; picture_medium?: string }>;
    }>("/genre"),
    fetchDeezerCached<{
      data?: Array<{
        id?: number;
        name?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    }>("/chart/0/artists?limit=20"),
  ]);

  const globalTop50 =
    globalRes.status === "fulfilled"
      ? (globalRes.value.data ?? [])
          .map(mapDeezerTrack)
          .filter((x): x is DeezerTrack => x !== null)
      : [];

  const indiaChart =
    indiaRes.status === "fulfilled"
      ? (indiaRes.value.data ?? [])
          .map(mapDeezerTrack)
          .filter((x): x is DeezerTrack => x !== null)
      : [];

  const genres: DeezerGenre[] =
    genreRes.status === "fulfilled"
      ? (genreRes.value.data ?? [])
          .filter((g) => g.id && g.id !== 0 && g.name)
          .slice(0, 14)
          .map((g) => ({
            id: String(g.id),
            name: g.name as string,
            image: g.picture_medium || "",
          }))
      : [];

  const trendingArtists: DeezerArtist[] =
    artistRes.status === "fulfilled"
      ? (artistRes.value.data ?? [])
          .filter((a) => a.id && a.name)
          .map((a) => ({
            id: String(a.id),
            name: a.name as string,
            image: a.picture_big || a.picture_medium || "",
          }))
      : [];

  const stale =
    globalRes.status === "rejected" &&
    indiaRes.status === "rejected" &&
    artistRes.status === "rejected";

  return { globalTop50, indiaChart, genres, trendingArtists, stale };
}

export async function getGenreTracks(genreId: string): Promise<DeezerTrack[]> {
  const res = await fetchDeezerCached<{ data?: RawDeezerTrack[] }>(
    `/chart/${encodeURIComponent(genreId)}/tracks?limit=30`
  );
  return (res.data ?? [])
    .map(mapDeezerTrack)
    .filter((x): x is DeezerTrack => x !== null);
}

export async function getArtistPage(artistId: string): Promise<{
  artist: DeezerArtist;
  topTracks: DeezerTrack[];
  albums: DeezerAlbum[];
  relatedArtists: DeezerArtist[];
}> {
  const id = encodeURIComponent(artistId);
  const [infoRes, topRes, albumsRes, relatedRes] = await Promise.allSettled([
    fetchDeezerCached<{
      id?: number;
      name?: string;
      picture_big?: string;
      picture_medium?: string;
    }>(`/artist/${id}`),
    fetchDeezerCached<{ data?: RawDeezerTrack[] }>(`/artist/${id}/top?limit=20`),
    fetchDeezerCached<{
      data?: Array<{
        id?: number;
        title?: string;
        cover_medium?: string;
        cover_big?: string;
        release_date?: string;
      }>;
    }>(`/artist/${id}/albums?limit=15`),
    fetchDeezerCached<{
      data?: Array<{
        id?: number;
        name?: string;
        picture_medium?: string;
        picture_big?: string;
      }>;
    }>(`/artist/${id}/related?limit=12`),
  ]);

  const artistInfo =
    infoRes.status === "fulfilled" ? infoRes.value : { id: artistId, name: "Artist" };

  return {
    artist: {
      id: String(artistInfo.id ?? artistId),
      name: artistInfo.name || "Artist",
      image:
        ("picture_big" in artistInfo && artistInfo.picture_big) ||
        ("picture_medium" in artistInfo && artistInfo.picture_medium) ||
        "",
    },
    topTracks:
      topRes.status === "fulfilled"
        ? (topRes.value.data ?? [])
            .map(mapDeezerTrack)
            .filter((x): x is DeezerTrack => x !== null)
        : [],
    albums:
      albumsRes.status === "fulfilled"
        ? (albumsRes.value.data ?? [])
            .filter((a) => a.id && a.title)
            .map((a) => ({
              id: String(a.id),
              title: a.title as string,
              image: a.cover_big || a.cover_medium || "",
              releaseDate: a.release_date,
            }))
        : [],
    relatedArtists:
      relatedRes.status === "fulfilled"
        ? (relatedRes.value.data ?? [])
            .filter((a) => a.id && a.name)
            .map((a) => ({
              id: String(a.id),
              name: a.name as string,
              image: a.picture_big || a.picture_medium || "",
            }))
        : [],
  };
}
