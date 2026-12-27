import { isStrictTrackMatch, normalizeTrackText } from "./matcher.ts";
import {
  decodeHtml,
  findStrictFreeYouTubeTrack,
  searchSaavn,
} from "./music-providers.ts";
import { fetchPublicSpotifyPlaylist } from "./spotify-public.ts";
import type { DiscoverAlbum, DiscoverPlaylist, Track } from "./types.ts";

/** Languages with a JioSaavn Top 50 playlist. */
export const CHART_LANGUAGES = [
  "hindi",
  "punjabi",
  "english",
  "tamil",
  "telugu",
  "malayalam",
  "kannada",
  "marathi",
  "bengali",
  "gujarati",
  "bhojpuri",
] as const;
export type ChartLanguage = (typeof CHART_LANGUAGES)[number];
export type TrendingTab = "all" | "spotify" | ChartLanguage;

function isChartLanguage(value: string): value is ChartLanguage {
  return (CHART_LANGUAGES as readonly string[]).includes(value);
}

export interface ChartEntry {
  title: string;
  artist: string;
  duration?: number;
  sourceChart: "spotify" | "apple" | "saavn";
  rank: number;
}

export interface TrendingChartResponse {
  tab: TrendingTab;
  tracks: Track[];
  albums?: DiscoverAlbum[];
  sources: string[];
  updatedAt: number;
}

const SPOTIFY_INDIA_TOP_50_ID = "37i9dQZEVXbLZ52XmnySJg";
const APPLE_INDIA_TOP_50_URL =
  "https://rss.applemarketingtools.com/api/v2/in/music/most-played/50/songs.json";
const JIOSAAVN_OFFICIAL_API = "https://www.jiosaavn.com/api.php";
const JIOSAAVN_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: "https://www.jiosaavn.com/",
};

export const TRENDING_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RESOLUTION_BATCH_SIZE = 6;

const tabCache = new Map<
  TrendingTab,
  { expiresAt: number; data: TrendingChartResponse }
>();
const inFlightTabRequests = new Map<TrendingTab, Promise<TrendingChartResponse>>();

export function parseTrendingTab(raw: string | null | undefined): TrendingTab {
  const tab = (raw || "").trim().toLowerCase();
  return tab === "spotify" || isChartLanguage(tab) ? tab : "all";
}

export function extractPrimaryArtist(artist: string): string {
  const first = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\//i)[0] ?? "";
  return first.trim() || artist.trim();
}

export function buildChartTrackKey(title: string, artist: string): string {
  return `${normalizeTrackText(title)}::${normalizeTrackText(extractPrimaryArtist(artist))}`;
}

export async function fetchSpotifyIndiaTop50(): Promise<ChartEntry[]> {
  try {
    const playlist = await fetchPublicSpotifyPlaylist(SPOTIFY_INDIA_TOP_50_ID);
    return playlist.tracks.slice(0, 50).map((t, idx) => ({
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      sourceChart: "spotify" as const,
      rank: idx + 1,
    }));
  } catch {
    return [];
  }
}

interface AppleMusicRssResponse {
  feed?: {
    results?: Array<{
      name?: string;
      artistName?: string;
    }>;
  };
}

export async function fetchAppleMusicIndiaTop50(): Promise<ChartEntry[]> {
  try {
    const res = await fetch(APPLE_INDIA_TOP_50_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as AppleMusicRssResponse;
    const results = Array.isArray(json?.feed?.results) ? json.feed.results : [];
    const out: ChartEntry[] = [];
    for (let i = 0; i < results.length && out.length < 50; i++) {
      const item = results[i];
      const title = (item?.name || "").trim();
      const artist = (item?.artistName || "").trim();
      if (!title || !artist) continue;
      out.push({
        title,
        artist,
        sourceChart: "apple",
        rank: i + 1,
      });
    }
    return out;
  } catch {
    return [];
  }
}

interface JioSaavnPlaylistSong {
  id?: string;
  title?: string;
  song?: string;
  image?: string;
  more_info?: {
    duration?: string | number;
    album?: string;
    artistMap?: {
      primary_artists?: Array<{ name?: string }>;
      artists?: Array<{ name?: string }>;
    };
  };
  primary_artists?: string;
  singers?: string;
}

function mapJioSaavnPlaylistSong(song: JioSaavnPlaylistSong): Track | null {
  const id = (song.id || "").trim();
  if (!id) return null;
  const title = decodeHtml((song.title || song.song || "").trim());
  if (!title) return null;

  const primaryList = song.more_info?.artistMap?.primary_artists;
  const fallbackList = song.more_info?.artistMap?.artists;
  const artistNames =
    primaryList && primaryList.length > 0
      ? primaryList.map((a) => a.name).filter(Boolean).join(", ")
      : fallbackList && fallbackList.length > 0
      ? fallbackList.map((a) => a.name).filter(Boolean).join(", ")
      : song.primary_artists || song.singers || "Unknown Artist";

  const artist = decodeHtml(artistNames.trim() || "Unknown Artist");
  const album = decodeHtml((song.more_info?.album || "Single").trim());
  const duration = Number(song.more_info?.duration) || 0;
  const image = (song.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500.");

  return {
    id,
    source: "saavn",
    title,
    artist,
    album,
    image,
    duration,
  };
}

export async function fetchJioSaavnPlaylistById(
  listId: string,
  limit = 50
): Promise<Track[]> {
  try {
    const detailsUrl = `${JIOSAAVN_OFFICIAL_API}?__call=playlist.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&listid=${encodeURIComponent(
      listId
    )}`;
    const detailsRes = await fetch(detailsUrl, {
      headers: JIOSAAVN_HEADERS,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!detailsRes.ok) return [];
    const detailsJson = (await detailsRes.json()) as {
      list?: JioSaavnPlaylistSong[];
    };
    const items = Array.isArray(detailsJson?.list) ? detailsJson.list : [];
    const tracks: Track[] = [];
    for (const item of items) {
      const mapped = mapJioSaavnPlaylistSong(item);
      if (mapped) tracks.push(mapped);
      if (tracks.length >= limit) break;
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function fetchJioSaavnChartPlaylist(
  query: string,
  limit = 50
): Promise<Track[]> {
  try {
    const searchUrl = `${JIOSAAVN_OFFICIAL_API}?__call=search.getPlaylistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(
      query
    )}`;
    const searchRes = await fetch(searchUrl, {
      headers: JIOSAAVN_HEADERS,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      results?: Array<{ id?: string }>;
    };
    const listId = searchJson?.results?.[0]?.id;
    if (!listId) return [];

    return fetchJioSaavnPlaylistById(listId, limit);
  } catch {
    return [];
  }
}

interface JioSaavnHomepageData {
  charts?: Array<{
    listid?: string;
    listname?: string;
  }>;
  new_albums?: Array<{
    albumid?: string;
    title?: string;
    text?: string;
    image?: string;
    year?: string;
    Artist?: {
      music?: Array<{ name?: string }>;
    };
  }>;
}

export async function fetchJioSaavnHomepageChartsAndAlbums(): Promise<{
  topChartListId: string | null;
  albums: DiscoverAlbum[];
}> {
  try {
    const res = await fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=content.getHomepageData&_format=json&_marker=0`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      }
    );
    if (!res.ok) return { topChartListId: null, albums: [] };
    const json = (await res.json()) as JioSaavnHomepageData;
    const topChartListId = json?.charts?.[0]?.listid?.trim() || null;
    const rawAlbums = Array.isArray(json?.new_albums) ? json.new_albums : [];
    const albums: DiscoverAlbum[] = [];
    for (const alb of rawAlbums) {
      const id = (alb?.albumid || "").trim();
      const title = decodeHtml((alb?.title || alb?.text || "").trim());
      if (!id || !title) continue;
      const artists =
        alb.Artist?.music
          ?.map((a) => decodeHtml((a?.name || "").trim()))
          .filter(Boolean)
          .join(", ") || "New Release";
      albums.push({
        id: `saavn:${id}`,
        title,
        subtitle: artists,
        image: (alb.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500."),
        year: alb.year,
        source: "saavn",
      });
    }
    return { topChartListId, albums };
  } catch {
    return { topChartListId: null, albums: [] };
  }
}

export function cleanTitleForSaavnSearch(title: string): string {
  return normalizeTrackText(
    title
      .replace(/\(\s*from\s+[^)]+\)/gi, "")
      .replace(/\[\s*from\s+[^\]]+\]/gi, "")
  );
}

export async function resolveEntryToSaavnTrack(
  entry: Pick<ChartEntry, "title" | "artist" | "duration">,
  searchFn: (query: string, limit?: number) => Promise<Track[]> = (q, l) =>
    searchSaavn(q, l)
): Promise<Track | null> {
  const primaryArtist = extractPrimaryArtist(entry.artist);
  const cleanTitle = cleanTitleForSaavnSearch(entry.title);
  const query = [cleanTitle, normalizeTrackText(primaryArtist)]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!query) return null;

  try {
    let candidates = await searchFn(query, 6);
    if (candidates.length === 0 && cleanTitle && cleanTitle !== query) {
      candidates = await searchFn(cleanTitle, 6);
    }
    for (const candidate of candidates) {
      if (candidate.source !== "saavn" || !candidate.id) continue;
      if (
        isStrictTrackMatch(
          candidate,
          entry.title,
          primaryArtist,
          entry.duration ?? 0
        ) ||
        isStrictTrackMatch(
          candidate,
          entry.title,
          entry.artist,
          entry.duration ?? 0
        )
      ) {
        return candidate;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function preferSaavnTracks(
  tracks: Track[],
  batchSize = RESOLUTION_BATCH_SIZE,
  searchFn: (query: string, limit?: number) => Promise<Track[]> = (q, l) =>
    searchSaavn(q, l)
): Promise<Track[]> {
  if (tracks.length === 0) return tracks;
  const resolved = [...tracks];
  for (let i = 0; i < tracks.length; i += batchSize) {
    const batch = tracks.slice(i, i + batchSize);
    const matches = await Promise.all(
      batch.map((t) =>
        t.source === "saavn"
          ? Promise.resolve(t)
          : resolveEntryToSaavnTrack(
              { title: t.title, artist: t.artist, duration: t.duration },
              searchFn
            )
      )
    );
    for (let j = 0; j < matches.length; j++) {
      if (matches[j]) {
        resolved[i + j] = matches[j]!;
      }
    }
  }
  return resolved;
}

export async function resolveEntriesInBatches(
  entries: ChartEntry[],
  searchFn: (query: string, limit?: number) => Promise<Track[]> = (q, l) =>
    searchSaavn(q, l),
  batchSize = RESOLUTION_BATCH_SIZE,
  ytFallbackFn: (entry: ChartEntry) => Promise<Track | null> = (entry) =>
    findStrictFreeYouTubeTrack(
      entry.title,
      extractPrimaryArtist(entry.artist),
      entry.duration ?? 0
    ).catch(() => null)
): Promise<Array<{ entry: ChartEntry; track: Track }>> {
  const resolved: Array<{ entry: ChartEntry; track: Track }> = [];
  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (entry) => {
        const saavnTrack = await resolveEntryToSaavnTrack(entry, searchFn);
        if (saavnTrack) return { entry, track: saavnTrack };
        const ytTrack = await ytFallbackFn(entry);
        return ytTrack ? { entry, track: ytTrack } : null;
      })
    );
    for (const item of batchResults) {
      if (item) resolved.push(item);
    }
  }
  return resolved;
}

export interface RankedChartTrack {
  track: Track;
  charts: Set<"spotify" | "apple" | "saavn">;
  rankSum: number;
}

export function rankAndDeduplicateTracks(
  items: Array<{
    track: Track;
    sourceChart: "spotify" | "apple" | "saavn";
    rank: number;
  }>,
  limit = 50
): Track[] {
  const byKey = new Map<string, RankedChartTrack>();

  for (const item of items) {
    const key = buildChartTrackKey(item.track.title, item.track.artist);
    if (!key || key === "::") continue;

    const existing = byKey.get(key);
    if (existing) {
      if (existing.track.source !== "saavn" && item.track.source === "saavn") {
        existing.track = item.track;
      }
      if (!existing.charts.has(item.sourceChart)) {
        existing.charts.add(item.sourceChart);
        existing.rankSum += item.rank;
      }
    } else {
      byKey.set(key, {
        track: item.track,
        charts: new Set([item.sourceChart]),
        rankSum: item.rank,
      });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      const chartDiff = b.charts.size - a.charts.size;
      if (chartDiff !== 0) return chartDiff;
      const avgA = a.rankSum / a.charts.size;
      const avgB = b.rankSum / b.charts.size;
      return avgA - avgB;
    })
    .slice(0, limit)
    .map((r) => r.track);
}

async function buildTrendingForTab(
  tab: TrendingTab
): Promise<TrendingChartResponse> {
  const updatedAt = Date.now();

  if (isChartLanguage(tab)) {
    const tracks = await fetchJioSaavnChartPlaylist(`${tab} Top 50`, 50);
    return {
      tab,
      tracks: rankAndDeduplicateTracks(
        tracks.map((track, idx) => ({
          track,
          sourceChart: "saavn" as const,
          rank: idx + 1,
        })),
        50
      ),
      sources: ["JioSaavn"],
      updatedAt,
    };
  }

  if (tab === "spotify") {
    const [spotifyEntries, appleEntries] = await Promise.all([
      fetchSpotifyIndiaTop50(),
      fetchAppleMusicIndiaTop50(),
    ]);
    const primary = spotifyEntries.length > 0 ? spotifyEntries : appleEntries;
    const sources =
      spotifyEntries.length > 0 ? ["Spotify India"] : ["Apple Music India"];
    const resolved = await resolveEntriesInBatches(primary);
    return {
      tab,
      tracks: rankAndDeduplicateTracks(
        resolved.map(({ entry, track }) => ({
          track,
          sourceChart: entry.sourceChart,
          rank: entry.rank,
        })),
        50
      ),
      sources,
      updatedAt,
    };
  }

  // tab === "all" ("Top 50 India")
  const [spotifyEntries, appleEntries, jioHome] = await Promise.all([
    fetchSpotifyIndiaTop50(),
    fetchAppleMusicIndiaTop50(),
    fetchJioSaavnHomepageChartsAndAlbums(),
  ]);

  const saavnTracks = jioHome.topChartListId
    ? await fetchJioSaavnPlaylistById(jioHome.topChartListId, 50)
    : await fetchJioSaavnChartPlaylist("Trending Today", 50);

  const toResolve: ChartEntry[] = [];
  const seenKeys = new Set<string>();
  for (const entry of [...spotifyEntries, ...appleEntries]) {
    const key = buildChartTrackKey(entry.title, entry.artist);
    if (!key || key === "::") continue;
    // Skip Saavn resolution if already present in JioSaavn's native playlist
    const nativeMatch = saavnTracks.find(
      (t) => buildChartTrackKey(t.title, t.artist) === key
    );
    if (nativeMatch) continue;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    toResolve.push(entry);
  }

  const resolvedRemote = await resolveEntriesInBatches(toResolve);
  const resolvedByKey = new Map<string, Track>();
  for (const { track } of resolvedRemote) {
    resolvedByKey.set(buildChartTrackKey(track.title, track.artist), track);
  }
  for (const track of saavnTracks) {
    const key = buildChartTrackKey(track.title, track.artist);
    if (!resolvedByKey.has(key)) resolvedByKey.set(key, track);
  }

  const combined: Array<{
    track: Track;
    sourceChart: "spotify" | "apple" | "saavn";
    rank: number;
  }> = [];

  for (const entry of [...spotifyEntries, ...appleEntries]) {
    const key = buildChartTrackKey(entry.title, entry.artist);
    const track = resolvedByKey.get(key);
    if (track) {
      combined.push({ track, sourceChart: entry.sourceChart, rank: entry.rank });
    }
  }

  for (let i = 0; i < saavnTracks.length; i++) {
    combined.push({
      track: saavnTracks[i],
      sourceChart: "saavn",
      rank: i + 1,
    });
  }

  const sources: string[] = [];
  if (spotifyEntries.length > 0) sources.push("Spotify");
  if (appleEntries.length > 0) sources.push("Apple Music");
  if (saavnTracks.length > 0) sources.push("JioSaavn");

  return {
    tab: "all",
    tracks: rankAndDeduplicateTracks(combined, 50),
    albums: jioHome.albums,
    sources,
    updatedAt,
  };
}

export async function getTrendingCharts(
  tab: TrendingTab
): Promise<TrendingChartResponse> {
  const now = Date.now();
  const cached = tabCache.get(tab);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const pending = inFlightTabRequests.get(tab);
  if (pending) return pending;

  const work = buildTrendingForTab(tab)
    .then((data) => {
      if (data.tracks.length > 0) {
        tabCache.set(tab, {
          expiresAt: Date.now() + TRENDING_CACHE_TTL_MS,
          data,
        });
      }
      return data;
    })
    .finally(() => {
      inFlightTabRequests.delete(tab);
    });

  inFlightTabRequests.set(tab, work);
  return work;
}

export function clearTrendingChartsCache(): void {
  tabCache.clear();
  inFlightTabRequests.clear();
  topChartsCache = null;
  trendingAlbumsCache = null;
}

const SPOTIFY_VIRAL_INDIA_ID = "37i9dQZEVXbMWDif5SCBJq";
const APPLE_INDIA_TOP_ALBUMS_URL =
  "https://rss.applemarketingtools.com/api/v2/in/music/most-played/25/albums.json";

let topChartsCache: { expiresAt: number; data: DiscoverPlaylist[] } | null = null;
let trendingAlbumsCache: { expiresAt: number; data: DiscoverAlbum[] } | null = null;

export async function fetchJioSaavnPlaylistDetailById(
  listId: string,
  limit = 50
): Promise<{
  id: string;
  title: string;
  subtitle: string;
  image: string;
  tracks: Track[];
} | null> {
  try {
    const detailsUrl = `${JIOSAAVN_OFFICIAL_API}?__call=playlist.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&listid=${encodeURIComponent(
      listId
    )}`;
    const res = await fetch(detailsUrl, {
      headers: JIOSAAVN_HEADERS,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      title?: string;
      subtitle?: string;
      header_desc?: string;
      image?: string;
      list?: JioSaavnPlaylistSong[];
    };
    const items = Array.isArray(json?.list) ? json.list : [];
    const tracks: Track[] = [];
    for (const item of items) {
      const mapped = mapJioSaavnPlaylistSong(item);
      if (mapped) tracks.push(mapped);
      if (tracks.length >= limit) break;
    }
    return {
      id: `saavn:${listId}`,
      title: decodeHtml((json.title || "Chart Playlist").trim()),
      subtitle: decodeHtml(
        (json.subtitle || json.header_desc || "JioSaavn").trim()
      ),
      image: (json.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500."),
      tracks,
    };
  } catch {
    return null;
  }
}

export async function resolveSpotifyPlaylistWithFallback(
  playlistId: string
): Promise<{
  id: string;
  title: string;
  subtitle: string;
  image: string;
  tracks: Track[];
}> {
  const parsed = await fetchPublicSpotifyPlaylist(playlistId);
  const entries: ChartEntry[] = parsed.tracks.slice(0, 50).map((t, idx) => ({
    title: t.title,
    artist: t.artist,
    duration: t.duration,
    sourceChart: "spotify",
    rank: idx + 1,
  }));
  const resolved = await resolveEntriesInBatches(entries);
  const tracks = rankAndDeduplicateTracks(
    resolved.map(({ entry, track }) => ({
      track,
      sourceChart: entry.sourceChart,
      rank: entry.rank,
    })),
    50
  );
  return {
    id: `spotify:${playlistId}`,
    title: parsed.title || "Spotify Chart",
    subtitle: "Spotify India",
    image: parsed.image || tracks[0]?.image || "",
    tracks,
  };
}

async function searchJioSaavnPlaylists(query: string): Promise<DiscoverPlaylist[]> {
  try {
    const url = `${JIOSAAVN_OFFICIAL_API}?__call=search.getPlaylistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(
      query
    )}`;
    const res = await fetch(url, {
      headers: JIOSAAVN_HEADERS,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{
        id?: string;
        title?: string;
        subtitle?: string;
        image?: string;
        more_info?: { song_count?: string | number };
      }>;
    };
    const out: DiscoverPlaylist[] = [];
    for (const pl of json?.results ?? []) {
      const id = (pl?.id || "").trim();
      const title = decodeHtml((pl?.title || "").trim());
      if (!id || !title) continue;
      out.push({
        id: `saavn:${id}`,
        title,
        subtitle: decodeHtml((pl.subtitle || "JioSaavn Chart").trim()),
        image: (pl.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500."),
        songCount: Number(pl.more_info?.song_count) || undefined,
        source: "saavn",
      });
      if (out.length >= 2) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function getDiscoverTopCharts(): Promise<DiscoverPlaylist[]> {
  const now = Date.now();
  if (topChartsCache && topChartsCache.expiresAt > now) {
    return topChartsCache.data;
  }

  const queries = [
    "India Superhits Top 50",
    "Trending Today",
    "Hindi Top 50",
    "Punjabi Top 50",
    "Tamil Top 50",
  ];

  const [homeRes, playlistSearches, spTop50, spViral50] = await Promise.all([
    fetch(
      `${JIOSAAVN_OFFICIAL_API}?__call=content.getHomepageData&_format=json&_marker=0`,
      {
        headers: JIOSAAVN_HEADERS,
        signal: AbortSignal.timeout(8_000),
        cache: "no-store",
      }
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null) as Promise<{
      charts?: Array<{
        listid?: string;
        listname?: string;
        image?: string;
      }>;
    } | null>,
    Promise.all(queries.map((q) => searchJioSaavnPlaylists(q))),
    fetchPublicSpotifyPlaylist(SPOTIFY_INDIA_TOP_50_ID).catch(() => null),
    fetchPublicSpotifyPlaylist(SPOTIFY_VIRAL_INDIA_ID).catch(() => null),
  ]);

  const byId = new Map<string, DiscoverPlaylist>();

  if (spTop50) {
    byId.set(`spotify:${SPOTIFY_INDIA_TOP_50_ID}`, {
      id: `spotify:${SPOTIFY_INDIA_TOP_50_ID}`,
      title: spTop50.title || "Top 50 - India",
      subtitle: "Spotify India",
      image: spTop50.image || "",
      songCount: spTop50.tracks.length || 50,
      source: "saavn",
    });
  }

  if (spViral50) {
    byId.set(`spotify:${SPOTIFY_VIRAL_INDIA_ID}`, {
      id: `spotify:${SPOTIFY_VIRAL_INDIA_ID}`,
      title: spViral50.title || "Viral 50 - India",
      subtitle: "Spotify India",
      image: spViral50.image || "",
      songCount: spViral50.tracks.length || 50,
      source: "saavn",
    });
  }

  for (const list of playlistSearches) {
    for (const pl of list) {
      if (!byId.has(pl.id)) byId.set(pl.id, pl);
    }
  }

  for (const ch of homeRes?.charts ?? []) {
    const id = (ch?.listid || "").trim();
    const title = decodeHtml((ch?.listname || "").trim());
    if (!id || !title) continue;
    const key = `saavn:${id}`;
    if (!byId.has(key)) {
      byId.set(key, {
        id: key,
        title,
        subtitle: "JioSaavn Charts",
        image: (ch.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500."),
        source: "saavn",
      });
    }
  }

  const data = Array.from(byId.values()).slice(0, 18);
  if (data.length > 0) {
    topChartsCache = { expiresAt: Date.now() + TRENDING_CACHE_TTL_MS, data };
  }
  return data;
}

async function resolveAlbumToSaavn(
  title: string,
  artist: string
): Promise<DiscoverAlbum | null> {
  const primaryArtist = extractPrimaryArtist(artist);
  const cleanTitle = cleanTitleForSaavnSearch(title);
  const q = [cleanTitle, normalizeTrackText(primaryArtist)]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!q) return null;

  try {
    const url = `${JIOSAAVN_OFFICIAL_API}?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(
      q
    )}`;
    const res = await fetch(url, {
      headers: JIOSAAVN_HEADERS,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{
        id?: string;
        title?: string;
        subtitle?: string;
        image?: string;
        year?: string;
        more_info?: {
          music?: string;
          artistMap?: { primary_artists?: Array<{ name?: string }> };
        };
      }>;
    };
    for (const alb of json?.results ?? []) {
      const id = (alb?.id || "").trim();
      const candTitle = decodeHtml((alb?.title || "").trim());
      if (!id || !candTitle) continue;
      const candArtist = decodeHtml(
        alb.more_info?.artistMap?.primary_artists
          ?.map((a) => a.name)
          .filter(Boolean)
          .join(", ") ||
          alb.more_info?.music ||
          alb.subtitle ||
          ""
      );
      if (
        isStrictTrackMatch(
          { title: candTitle, artist: candArtist, duration: 0 },
          title,
          primaryArtist,
          0
        )
      ) {
        return {
          id: `saavn:${id}`,
          title: candTitle,
          subtitle: candArtist || artist,
          image: (alb.image || "").replace(/-(?:50x50|150x150)\./i, "-500x500."),
          year: alb.year,
          source: "saavn",
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function getDiscoverTrendingAlbums(
  ytFallbackSearch?: (title: string, artist: string) => Promise<DiscoverAlbum | null>
): Promise<DiscoverAlbum[]> {
  const now = Date.now();
  if (trendingAlbumsCache && trendingAlbumsCache.expiresAt > now) {
    return trendingAlbumsCache.data;
  }

  const [jioHome, appleRes] = await Promise.all([
    fetchJioSaavnHomepageChartsAndAlbums(),
    fetch(APPLE_INDIA_TOP_ALBUMS_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null) as Promise<{
      feed?: {
        results?: Array<{ name?: string; artistName?: string }>;
      };
    } | null>,
  ]);

  const byKey = new Map<string, DiscoverAlbum>();
  for (const alb of jioHome.albums) {
    const key = buildChartTrackKey(alb.title, alb.subtitle);
    if (key && !byKey.has(key)) byKey.set(key, alb);
  }

  const appleAlbums = (appleRes?.feed?.results ?? []).slice(0, 25);
  for (let i = 0; i < appleAlbums.length; i += RESOLUTION_BATCH_SIZE) {
    const batch = appleAlbums.slice(i, i + RESOLUTION_BATCH_SIZE);
    const resolved = await Promise.all(
      batch.map(async (entry) => {
        const title = (entry?.name || "").trim();
        const artist = (entry?.artistName || "").trim();
        if (!title || !artist) return null;
        const key = buildChartTrackKey(title, artist);
        if (byKey.has(key)) return null;
        const saavnAlb = await resolveAlbumToSaavn(title, artist);
        if (saavnAlb) return saavnAlb;
        if (ytFallbackSearch) return ytFallbackSearch(title, artist).catch(() => null);
        return null;
      })
    );
    for (const alb of resolved) {
      if (!alb) continue;
      const key = buildChartTrackKey(alb.title, alb.subtitle);
      if (!byKey.has(key)) byKey.set(key, alb);
    }
  }

  const data = Array.from(byKey.values()).slice(0, 18);
  if (data.length > 0) {
    trendingAlbumsCache = { expiresAt: Date.now() + TRENDING_CACHE_TTL_MS, data };
  }
  return data;
}
