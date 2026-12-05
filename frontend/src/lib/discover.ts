import { decodeHtml, mapSaavnSong, searchSaavn, type SaavnSong } from "./music-providers";
import type {
  DiscoverAlbum,
  DiscoverArtist,
  DiscoverCategory,
  DiscoverCollectionDetail,
  DiscoverHomeFeed,
  DiscoverPlaylist,
  Track,
} from "./types";

const SAAVN_BASE = "https://saavn.sumit.co/api";
const JIOSAAVN_LAUNCH_URL =
  "https://www.jiosaavn.com/api.php?__call=webapi.getLaunchData&api_version=4&_format=json&_marker=0&ctx=web6dot0";

const CACHE_TTL_MS = 30 * 60 * 1000;
const responseCache = new Map<string, { data: unknown; expiresAt: number }>();

const DISCOVER_CATEGORIES: DiscoverCategory[] = [
  { id: "hindi", name: "Hindi" },
  { id: "english", name: "English" },
  { id: "punjabi", name: "Punjabi" },
  { id: "pop", name: "Pop" },
  { id: "hip-hop", name: "Hip-Hop" },
  { id: "bollywood", name: "Bollywood" },
  { id: "lo-fi", name: "Lo-Fi" },
  { id: "workout", name: "Workout" },
];

const CURATED_ARTISTS = [
  "Arijit Singh",
  "Pritam",
  "The Weeknd",
  "Diljit Dosanjh",
  "Anirudh Ravichander",
  "Shreya Ghoshal",
  "Karan Aujla",
  "Taylor Swift",
  "A.R. Rahman",
  "Badshah",
  "Billie Eilish",
  "Atif Aslam",
];

function upgradeSaavnImage(url?: string): string {
  if (!url) return "";
  return url
    .replace(/-150x150(\.[a-z]+)(\?.*)?$/i, "-500x500$1$2")
    .replace(/-50x50(\.[a-z]+)(\?.*)?$/i, "-500x500$1$2");
}

function pickImageArray(
  images: Array<{ quality?: string; url?: string }> | string | undefined
): string {
  if (typeof images === "string") return upgradeSaavnImage(images);
  if (Array.isArray(images) && images.length > 0) {
    const preferred =
      images.find((i) => i.quality === "500x500") ?? images[images.length - 1];
    return upgradeSaavnImage(preferred?.url);
  }
  return "";
}

async function fetchCached<T>(
  key: string,
  loader: () => Promise<T>
): Promise<{ data: T; stale: boolean }> {
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && now < cached.expiresAt) {
    return { data: cached.data as T, stale: false };
  }
  try {
    const data = await loader();
    responseCache.set(key, { data, expiresAt: now + CACHE_TTL_MS });
    return { data, stale: false };
  } catch (err) {
    if (cached) {
      return { data: cached.data as T, stale: true };
    }
    throw err;
  }
}

async function fetchJson<T>(url: string, timeoutMs = 6000): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Upstream returned ${res.status}`);
  }
  return (await res.json()) as T;
}

async function resolveSongsByIds(ids: string[]): Promise<Track[]> {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 25);
  if (unique.length === 0) return [];
  try {
    const json = await fetchJson<{ data?: SaavnSong[] }>(
      `${SAAVN_BASE}/songs?ids=${encodeURIComponent(unique.join(","))}`
    );
    return (json.data ?? [])
      .map(mapSaavnSong)
      .filter((t): t is Track => t !== null);
  } catch {
    return [];
  }
}

async function fetchCuratedArtists(): Promise<DiscoverArtist[]> {
  const settled = await Promise.allSettled(
    CURATED_ARTISTS.map(async (name): Promise<DiscoverArtist | null> => {
      const json = await fetchJson<{
        data?: {
          results?: Array<{
            id?: string;
            name?: string;
            role?: string;
            image?: Array<{ quality?: string; url?: string }> | string;
          }>;
        };
      }>(`${SAAVN_BASE}/search/artists?query=${encodeURIComponent(name)}&limit=1`, 4500);
      const first = json.data?.results?.[0];
      if (!first?.id || !first.name) return null;
      return {
        id: String(first.id),
        name: decodeHtml(first.name),
        image: pickImageArray(first.image),
        role: first.role ? decodeHtml(first.role) : undefined,
      };
    })
  );

  return settled
    .filter(
      (r): r is PromiseFulfilledResult<DiscoverArtist | null> =>
        r.status === "fulfilled"
    )
    .map((r) => r.value)
    .filter((a): a is DiscoverArtist => a !== null);
}

interface JioSaavnLaunchItem {
  id?: string;
  title?: string;
  subtitle?: string;
  type?: string;
  image?: string;
  year?: string;
  count?: number | string;
  more_info?: {
    firstname?: string;
    music?: string;
    artistMap?: {
      primary_artists?: Array<{ name?: string }>;
    };
  };
}

function mapLaunchAlbum(item: JioSaavnLaunchItem): DiscoverAlbum | null {
  if (!item.id || !item.title || item.type !== "album") return null;
  const primary = item.more_info?.artistMap?.primary_artists
    ?.map((a) => a.name)
    .filter(Boolean)
    .join(", ");
  const subtitle = decodeHtml(
    primary || item.more_info?.music || item.subtitle || "Album"
  );
  return {
    id: String(item.id),
    title: decodeHtml(item.title),
    subtitle,
    image: upgradeSaavnImage(item.image),
    year: item.year ? String(item.year) : undefined,
    source: "saavn",
  };
}

function mapLaunchPlaylist(item: JioSaavnLaunchItem): DiscoverPlaylist | null {
  if (!item.id || !item.title || item.type !== "playlist") return null;
  return {
    id: String(item.id),
    title: decodeHtml(item.title),
    subtitle: decodeHtml(
      item.subtitle || item.more_info?.firstname || "JioSaavn Chart"
    ),
    image: upgradeSaavnImage(item.image),
    songCount: Number(item.count) || undefined,
    source: "saavn",
  };
}

async function fetchAppleRssAndSaavnFallback(): Promise<{
  trendingSongs: Track[];
  trendingAlbums: DiscoverAlbum[];
  topCharts: DiscoverPlaylist[];
}> {
  const [inSongsRes, usSongsRes, plRes, albRes] = await Promise.allSettled([
    fetchJson<{
      feed?: { results?: Array<{ name?: string; artistName?: string }> };
    }>(
      "https://rss.marketingtools.apple.com/api/v2/in/music/most-played/25/songs.json",
      5000
    ),
    fetchJson<{
      feed?: { results?: Array<{ name?: string; artistName?: string }> };
    }>(
      "https://rss.marketingtools.apple.com/api/v2/us/music/most-played/25/songs.json",
      5000
    ),
    fetchJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          songCount?: number;
          image?: Array<{ quality?: string; url?: string }> | string;
        }>;
      };
    }>(`${SAAVN_BASE}/search/playlists?query=Trending+Today+India&limit=12`),
    fetchJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          year?: string;
          artists?: { primary?: Array<{ name?: string }> };
          image?: Array<{ quality?: string; url?: string }> | string;
        }>;
      };
    }>(`${SAAVN_BASE}/search/albums?query=Latest+Hindi+2026&limit=12`),
  ]);

  const appleItems: Array<{ name: string; artistName: string }> = [];
  if (inSongsRes.status === "fulfilled") {
    for (const item of inSongsRes.value.feed?.results ?? []) {
      if (item.name && item.artistName) {
        appleItems.push({ name: item.name, artistName: item.artistName });
      }
    }
  }
  if (usSongsRes.status === "fulfilled") {
    for (const item of (usSongsRes.value.feed?.results ?? []).slice(0, 8)) {
      if (item.name && item.artistName) {
        appleItems.push({ name: item.name, artistName: item.artistName });
      }
    }
  }

  const resolvedSongs = await Promise.allSettled(
    appleItems.slice(0, 14).map(async (item) => {
      const hits = await searchSaavn(`${item.name} ${item.artistName}`, 1);
      return hits[0] ?? null;
    })
  );

  const seenTrackIds = new Set<string>();
  const trendingSongs: Track[] = [];
  for (const res of resolvedSongs) {
    if (res.status === "fulfilled" && res.value && !seenTrackIds.has(res.value.id)) {
      seenTrackIds.add(res.value.id);
      trendingSongs.push(res.value);
    }
  }

  if (trendingSongs.length === 0) {
    const fallbackTracks = await searchSaavn("Trending Today Hindi", 16).catch(
      () => []
    );
    trendingSongs.push(...fallbackTracks);
  }

  const topCharts: DiscoverPlaylist[] =
    plRes.status === "fulfilled"
      ? (plRes.value.data?.results ?? [])
          .filter((p) => p.id && p.name)
          .map((p) => ({
            id: String(p.id),
            title: decodeHtml(p.name as string),
            subtitle: "JioSaavn Chart",
            image: pickImageArray(p.image),
            songCount: Number(p.songCount) || undefined,
            source: "saavn" as const,
          }))
      : [];

  const trendingAlbums: DiscoverAlbum[] =
    albRes.status === "fulfilled"
      ? (albRes.value.data?.results ?? [])
          .filter((a) => a.id && a.name)
          .map((a) => ({
            id: String(a.id),
            title: decodeHtml(a.name as string),
            subtitle:
              decodeHtml(
                a.artists?.primary?.map((p) => p.name).filter(Boolean).join(", ") ||
                  "Album"
              ),
            image: pickImageArray(a.image),
            year: a.year ? String(a.year) : undefined,
            source: "saavn" as const,
          }))
      : [];

  return { trendingSongs, trendingAlbums, topCharts };
}

export async function getDiscoverHomeFeed(): Promise<DiscoverHomeFeed> {
  const { data, stale } = await fetchCached("discover:home:v2", async () => {
    const artistsPromise = fetchCuratedArtists();

    let trendingSongs: Track[] = [];
    let trendingAlbums: DiscoverAlbum[] = [];
    let topCharts: DiscoverPlaylist[] = [];

    try {
      const launchRes = await fetch(JIOSAAVN_LAUNCH_URL, {
        headers: {
          Accept: "application/json",
          Cookie: "L=hindi%2Cenglish%2Cpunjabi",
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(5500),
        cache: "no-store",
      });
      if (!launchRes.ok) {
        throw new Error(`JioSaavn launch returned ${launchRes.status}`);
      }
      const launch = (await launchRes.json()) as {
        new_trending?: JioSaavnLaunchItem[];
        new_albums?: JioSaavnLaunchItem[];
        charts?: JioSaavnLaunchItem[];
        top_playlists?: JioSaavnLaunchItem[];
      };

      const rawTrending = [
        ...(launch.new_trending ?? []),
        ...(launch.new_albums ?? []),
      ];

      const songIds = rawTrending
        .filter((i) => i.type === "song" && i.id)
        .map((i) => String(i.id));

      const albumMap = new Map<string, DiscoverAlbum>();
      for (const item of [...(launch.new_albums ?? []), ...(launch.new_trending ?? [])]) {
        const mapped = mapLaunchAlbum(item);
        if (mapped && !albumMap.has(mapped.id)) {
          albumMap.set(mapped.id, mapped);
        }
      }
      trendingAlbums = Array.from(albumMap.values()).slice(0, 18);

      const chartMap = new Map<string, DiscoverPlaylist>();
      for (const item of [...(launch.charts ?? []), ...(launch.top_playlists ?? [])]) {
        const mapped = mapLaunchPlaylist(item);
        if (mapped && !chartMap.has(mapped.id)) {
          chartMap.set(mapped.id, mapped);
        }
      }
      topCharts = Array.from(chartMap.values()).slice(0, 18);

      trendingSongs = await resolveSongsByIds(songIds);

      // Top up trendingSongs from the #1 live chart if launch data had mostly albums
      if (trendingSongs.length < 12 && topCharts[0]) {
        try {
          const chartDetail = await getDiscoverPlaylist(topCharts[0].id);
          const seen = new Set(trendingSongs.map((t) => t.id));
          for (const t of chartDetail.tracks) {
            if (!seen.has(t.id)) {
              seen.add(t.id);
              trendingSongs.push(t);
            }
            if (trendingSongs.length >= 20) break;
          }
        } catch {
          // Ignore top-up failure
        }
      }
    } catch {
      const fallback = await fetchAppleRssAndSaavnFallback();
      trendingSongs = fallback.trendingSongs;
      trendingAlbums = fallback.trendingAlbums;
      topCharts = fallback.topCharts;
    }

    if (trendingSongs.length === 0 && trendingAlbums.length === 0 && topCharts.length === 0) {
      const fallback = await fetchAppleRssAndSaavnFallback();
      trendingSongs = fallback.trendingSongs;
      trendingAlbums = fallback.trendingAlbums;
      topCharts = fallback.topCharts;
    }

    const trendingArtists = await artistsPromise;

    return {
      trendingSongs,
      trendingAlbums,
      topCharts,
      trendingArtists,
      categories: DISCOVER_CATEGORIES,
    };
  });

  return { ...data, stale };
}

export async function getDiscoverAlbum(
  id: string
): Promise<DiscoverCollectionDetail> {
  const { data } = await fetchCached(`discover:album:${id}`, async () => {
    const json = await fetchJson<{
      data?: {
        id?: string;
        name?: string;
        description?: string;
        year?: string | number;
        image?: Array<{ quality?: string; url?: string }> | string;
        artists?: { primary?: Array<{ name?: string }> };
        songs?: SaavnSong[];
      };
    }>(`${SAAVN_BASE}/albums?id=${encodeURIComponent(id)}`);

    const alb = json.data;
    if (!alb?.id) {
      throw new Error("Album not found");
    }

    const tracks = (alb.songs ?? [])
      .map(mapSaavnSong)
      .filter((t): t is Track => t !== null);

    const primaryArtists = alb.artists?.primary
      ?.map((a) => a.name)
      .filter(Boolean)
      .join(", ");

    return {
      id: String(alb.id),
      title: decodeHtml(alb.name || "Untitled Album"),
      subtitle: decodeHtml(primaryArtists || alb.description || "Album"),
      image: pickImageArray(alb.image),
      year: alb.year ? String(alb.year) : undefined,
      type: "album" as const,
      tracks,
    };
  });
  return data;
}

export async function getDiscoverPlaylist(
  id: string
): Promise<DiscoverCollectionDetail> {
  const { data } = await fetchCached(`discover:playlist:${id}`, async () => {
    const json = await fetchJson<{
      data?: {
        id?: string;
        name?: string;
        description?: string;
        year?: string | number;
        image?: Array<{ quality?: string; url?: string }> | string;
        songs?: SaavnSong[];
      };
    }>(`${SAAVN_BASE}/playlists?id=${encodeURIComponent(id)}&limit=50`);

    const pl = json.data;
    if (!pl?.id) {
      throw new Error("Playlist not found");
    }

    const tracks = (pl.songs ?? [])
      .map(mapSaavnSong)
      .filter((t): t is Track => t !== null);

    return {
      id: String(pl.id),
      title: decodeHtml(pl.name || "Chart Playlist"),
      subtitle: decodeHtml(pl.description || "JioSaavn Playlist"),
      image: pickImageArray(pl.image),
      year: pl.year ? String(pl.year) : undefined,
      type: "playlist" as const,
      tracks,
    };
  });
  return data;
}

export async function getDiscoverArtist(id: string): Promise<{
  artist: DiscoverArtist;
  topTracks: Track[];
  albums: DiscoverAlbum[];
  relatedArtists: DiscoverArtist[];
}> {
  const { data } = await fetchCached(`discover:artist:${id}`, async () => {
    const json = await fetchJson<{
      data?: {
        id?: string;
        name?: string;
        dominantType?: string;
        image?: Array<{ quality?: string; url?: string }> | string;
        topSongs?: SaavnSong[];
        topAlbums?: Array<{
          id?: string;
          name?: string;
          year?: string | number;
          image?: Array<{ quality?: string; url?: string }> | string;
          artists?: { primary?: Array<{ name?: string }> };
        }>;
        similarArtists?: Array<{
          id?: string;
          name?: string;
          image?: Array<{ quality?: string; url?: string }> | string;
        }>;
      };
    }>(`${SAAVN_BASE}/artists/${encodeURIComponent(id)}`);

    const art = json.data;
    if (!art?.id) {
      throw new Error("Artist not found");
    }

    const artist: DiscoverArtist = {
      id: String(art.id),
      name: decodeHtml(art.name || "Artist"),
      image: pickImageArray(art.image),
      role: art.dominantType ? decodeHtml(art.dominantType) : undefined,
    };

    const topTracks = (art.topSongs ?? [])
      .map(mapSaavnSong)
      .filter((t): t is Track => t !== null);

    const albums: DiscoverAlbum[] = (art.topAlbums ?? [])
      .filter((a) => a.id && a.name)
      .map((a) => ({
        id: String(a.id),
        title: decodeHtml(a.name as string),
        subtitle:
          decodeHtml(
            a.artists?.primary?.map((p) => p.name).filter(Boolean).join(", ") ||
              artist.name
          ),
        image: pickImageArray(a.image),
        year: a.year ? String(a.year) : undefined,
        source: "saavn" as const,
      }));

    const relatedArtists: DiscoverArtist[] = (art.similarArtists ?? [])
      .filter((r) => r.id && r.name)
      .slice(0, 10)
      .map((r) => ({
        id: String(r.id),
        name: decodeHtml(r.name as string),
        image: pickImageArray(r.image),
      }));

    return { artist, topTracks, albums, relatedArtists };
  });
  return data;
}

const CATEGORY_QUERIES: Record<string, string> = {
  hindi: "Latest Hindi Hits 2026",
  english: "Top English Pop Hits 2026",
  punjabi: "Top Punjabi Hits 2026",
  pop: "Pop Hits 2026",
  "hip-hop": "Hip Hop Rap Hits",
  bollywood: "Bollywood Romantic Hits",
  "lo-fi": "Lofi Chill Beats",
  workout: "Workout Gym Motivation",
};

export async function getDiscoverCategory(id: string): Promise<{
  id: string;
  tracks: Track[];
  albums: DiscoverAlbum[];
  playlists: DiscoverPlaylist[];
}> {
  const { data } = await fetchCached(`discover:cat:${id}`, async () => {
    const query = CATEGORY_QUERIES[id.toLowerCase()] ?? id;
    const [tracksRes, albumsRes, playlistsRes] = await Promise.allSettled([
      searchSaavn(query, 20),
      fetchJson<{
        data?: {
          results?: Array<{
            id?: string;
            name?: string;
            year?: string;
            artists?: { primary?: Array<{ name?: string }> };
            image?: Array<{ quality?: string; url?: string }> | string;
          }>;
        };
      }>(`${SAAVN_BASE}/search/albums?query=${encodeURIComponent(query)}&limit=10`),
      fetchJson<{
        data?: {
          results?: Array<{
            id?: string;
            name?: string;
            songCount?: number;
            image?: Array<{ quality?: string; url?: string }> | string;
          }>;
        };
      }>(`${SAAVN_BASE}/search/playlists?query=${encodeURIComponent(query)}&limit=8`),
    ]);

    const tracks = tracksRes.status === "fulfilled" ? tracksRes.value : [];
    const albums: DiscoverAlbum[] =
      albumsRes.status === "fulfilled"
        ? (albumsRes.value.data?.results ?? [])
            .filter((a) => a.id && a.name)
            .map((a) => ({
              id: String(a.id),
              title: decodeHtml(a.name as string),
              subtitle: decodeHtml(
                a.artists?.primary?.map((p) => p.name).filter(Boolean).join(", ") ||
                  "Album"
              ),
              image: pickImageArray(a.image),
              year: a.year ? String(a.year) : undefined,
              source: "saavn" as const,
            }))
        : [];
    const playlists: DiscoverPlaylist[] =
      playlistsRes.status === "fulfilled"
        ? (playlistsRes.value.data?.results ?? [])
            .filter((p) => p.id && p.name)
            .map((p) => ({
              id: String(p.id),
              title: decodeHtml(p.name as string),
              subtitle: "JioSaavn Playlist",
              image: pickImageArray(p.image),
              songCount: Number(p.songCount) || undefined,
              source: "saavn" as const,
            }))
        : [];

    return { id, tracks, albums, playlists };
  });
  return data;
}
