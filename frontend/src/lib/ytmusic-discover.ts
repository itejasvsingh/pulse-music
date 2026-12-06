import { Innertube } from "youtubei.js";
import {
  fetchJioSaavnPlaylistDetailById,
  getDiscoverTopCharts,
  getDiscoverTrendingAlbums,
  preferSaavnTracks,
  resolveSpotifyPlaylistWithFallback,
} from "./trending-charts";
import type {
  DiscoverAlbum,
  DiscoverArtist,
  DiscoverCategory,
  DiscoverCollectionDetail,
  DiscoverHomeFeed,
  DiscoverPlaylist,
  Track,
} from "./types";

const HOME_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DETAIL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const cache = new Map<string, { data: unknown; expiresAt: number }>();

let clientPromise: Promise<Innertube> | null = null;

async function getYtMusicClient(): Promise<Innertube> {
  if (!clientPromise) {
    clientPromise = Innertube.create({
      location: "IN",
      lang: "en",
      retrieve_player: false,
      generate_session_locally: true,
    }).catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

async function fetchCached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<{ data: T; stale: boolean }> {
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && now < cached.expiresAt) {
    return { data: cached.data as T, stale: false };
  }
  try {
    const data = await loader();
    cache.set(key, { data, expiresAt: now + ttlMs });
    return { data, stale: false };
  } catch (err) {
    if (cached) {
      return { data: cached.data as T, stale: true };
    }
    throw err;
  }
}

type UnknownObj = Record<string, unknown>;

function readText(val: unknown): string {
  if (typeof val === "string") return val.trim();
  if (val && typeof val === "object") {
    const obj = val as UnknownObj;
    if (typeof obj.text === "string") return obj.text.trim();
    if (typeof obj.name === "string") return obj.name.trim();
    if (Array.isArray(obj.runs)) {
      return obj.runs
        .map((r) =>
          r && typeof r === "object" && typeof (r as UnknownObj).text === "string"
            ? ((r as UnknownObj).text as string)
            : ""
        )
        .join("")
        .trim();
    }
  }
  return "";
}

function readThumbnail(val: unknown, fallbackVideoId?: string): string {
  const list = Array.isArray(val)
    ? val
    : val && typeof val === "object" && Array.isArray((val as UnknownObj).contents)
    ? ((val as UnknownObj).contents as unknown[])
    : val && typeof val === "object" && Array.isArray((val as UnknownObj).thumbnails)
    ? ((val as UnknownObj).thumbnails as unknown[])
    : [];

  if (list.length > 0) {
    const last = list[list.length - 1] as UnknownObj | undefined;
    if (last && typeof last.url === "string" && last.url) {
      return last.url;
    }
  }
  if (fallbackVideoId) {
    return `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`;
  }
  return "";
}

function parseDurationSeconds(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  if (val && typeof val === "object") {
    const obj = val as UnknownObj;
    if (typeof obj.seconds === "number" && Number.isFinite(obj.seconds)) {
      return Math.round(obj.seconds);
    }
    if (typeof obj.text === "string") {
      return parseDurationSeconds(obj.text);
    }
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const parts = trimmed.split(":").map(Number);
    if (parts.length >= 2 && parts.length <= 3 && parts.every(Number.isFinite)) {
      return parts.reduce((acc, p) => acc * 60 + p, 0);
    }
  }
  return 0;
}

function readFlexColumnText(item: UnknownObj, idx: number): string {
  const cols = item.flex_columns;
  if (!Array.isArray(cols) || !cols[idx]) return "";
  const col = cols[idx] as UnknownObj;
  return readText(col.title) || readText(col.text);
}

function readArtists(item: UnknownObj): string {
  for (const key of ["artists", "authors"]) {
    const arr = item[key];
    if (Array.isArray(arr) && arr.length > 0) {
      const names = arr
        .map((a) =>
          typeof a === "string"
            ? a
            : a && typeof a === "object"
            ? readText((a as UnknownObj).name) || readText(a)
            : ""
        )
        .filter(Boolean);
      if (names.length > 0) return names.join(", ");
    }
  }
  const author = readText(item.author);
  if (author) return author;

  const col1 = readFlexColumnText(item, 1);
  if (col1) {
    const firstPart = col1.split("•")[0]?.trim();
    if (firstPart) return firstPart;
  }

  const sub = readText(item.subtitle);
  if (sub) {
    const parts = sub.split("•").map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) return parts[0];
  }
  return "YouTube Music";
}

function extractVideoId(item: UnknownObj): string | null {
  const direct =
    (typeof item.id === "string" && item.id) ||
    (typeof item.video_id === "string" && item.video_id) ||
    "";
  if (/^[a-zA-Z0-9_-]{11}$/.test(direct)) return direct;
  const endpoint = item.endpoint as UnknownObj | undefined;
  const payload = endpoint?.payload as UnknownObj | undefined;
  if (payload && typeof payload.videoId === "string" && payload.videoId) {
    return payload.videoId;
  }
  return null;
}

function mapResponsiveTrack(raw: unknown, fallbackAlbum = "YouTube Music"): Track | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as UnknownObj;
  const vid = extractVideoId(item);
  if (!vid) return null;

  const title =
    readText(item.title) ||
    readText(item.name) ||
    readFlexColumnText(item, 0) ||
    "Untitled";
  const artist = readArtists(item);
  const album = readText(item.album) || fallbackAlbum;
  const image = readThumbnail(item.thumbnail, vid);
  const fixedCols = Array.isArray(item.fixed_columns) ? item.fixed_columns : [];
  const fixedText =
    fixedCols[0] && typeof fixedCols[0] === "object"
      ? readText((fixedCols[0] as UnknownObj).title)
      : "";
  const duration =
    parseDurationSeconds(item.duration) || parseDurationSeconds(fixedText);

  return {
    id: vid,
    source: "youtube",
    title,
    artist,
    album,
    image,
    duration,
  };
}

function mapTwoRowAlbum(raw: unknown, fallbackArtist = "Album"): DiscoverAlbum | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as UnknownObj;
  const id =
    (typeof item.id === "string" && item.id) ||
    ((item.endpoint as UnknownObj | undefined)?.payload as UnknownObj | undefined)
      ?.browseId;
  if (typeof id !== "string" || !id) return null;
  if (item.item_type && item.item_type !== "album") return null;

  const title = readText(item.title) || readText(item.name);
  if (!title) return null;

  const subtitle = readArtists(item) || readText(item.subtitle) || fallbackArtist;
  const year = item.year ? String(item.year) : undefined;
  return {
    id,
    title,
    subtitle,
    image: readThumbnail(item.thumbnail),
    year,
    source: "saavn", // UI collection type compatibility; tracks inside are youtube
  };
}

function mapTwoRowPlaylist(raw: unknown): DiscoverPlaylist | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as UnknownObj;
  const rawId =
    (typeof item.id === "string" && item.id) ||
    ((item.endpoint as UnknownObj | undefined)?.payload as UnknownObj | undefined)
      ?.browseId;
  if (typeof rawId !== "string" || !rawId) return null;
  if (
    item.item_type &&
    item.item_type !== "playlist" &&
    !rawId.startsWith("VL") &&
    !rawId.startsWith("PL") &&
    !rawId.startsWith("RDCLAK")
  ) {
    return null;
  }

  const title = readText(item.title) || readText(item.name);
  if (!title) return null;

  const subtitle = readText(item.subtitle);
  if (/^chart\s*[•·]\s*youtube charts$/i.test(subtitle)) {
    return null;
  }

  const id = rawId.startsWith("VL") ? rawId.slice(2) : rawId;
  return {
    id,
    title,
    subtitle: subtitle || "YouTube Music Playlist",
    image: readThumbnail(item.thumbnail),
    source: "saavn",
  };
}

function extractArtistsFromItems(
  items: unknown[],
  out: Map<string, DiscoverArtist>
): void {
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as UnknownObj;
    const arr = Array.isArray(item.artists) ? item.artists : [];
    for (const a of arr) {
      if (!a || typeof a !== "object") continue;
      const art = a as UnknownObj;
      const cid =
        (typeof art.channel_id === "string" && art.channel_id) ||
        ((art.endpoint as UnknownObj | undefined)?.payload as UnknownObj | undefined)
          ?.browseId;
      const name = readText(art.name) || readText(art);
      if (typeof cid === "string" && cid.startsWith("UC") && name && !out.has(cid)) {
        out.set(cid, {
          id: cid,
          name,
          image: readThumbnail(item.thumbnail),
        });
      }
    }
  }
}

const NON_SONG_TITLE_RE =
  /\b(title announcement|official teaser|official trailer|teaser|trailer|promo|making of|dialogue|jukebox)\b/i;

function isCleanTrendingSong(tr: Track | null, itemType?: unknown): tr is Track {
  if (!tr) return false;
  if (itemType === "video") return false;
  if (NON_SONG_TITLE_RE.test(tr.title)) return false;
  return true;
}

export async function getDiscoverHome(): Promise<DiscoverHomeFeed> {
  const { data, stale } = await fetchCached(
    "ytm:home:v7",
    HOME_CACHE_TTL_MS,
    async () => {
      const yt = await getYtMusicClient();

      const [exploreRes, homeRes] = await Promise.allSettled([
        yt.music.getExplore().catch(() => null),
        yt.music.getHomeFeed().catch(() => null),
      ]);

      const songMap = new Map<string, Track>();
      const albumMap = new Map<string, DiscoverAlbum>();
      const chartMap = new Map<string, DiscoverPlaylist>();
      const artistMap = new Map<string, DiscoverArtist>();
      const categoryMap = new Map<string, DiscoverCategory>();

      const processSectionItems = (items: unknown[], categoriesOnly = false) => {
        if (!categoriesOnly) {
          extractArtistsFromItems(items, artistMap);
        }
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const obj = item as UnknownObj;
          const type = obj.type;

          if (type === "MusicNavigationButton") {
            const name = readText(obj.button_text);
            const payload = (obj.endpoint as UnknownObj | undefined)?.payload as
              | UnknownObj
              | undefined;
            const browseId =
              typeof payload?.browseId === "string" ? payload.browseId : "";
            const params =
              typeof payload?.params === "string" ? payload.params : undefined;
            if (name && browseId && !categoryMap.has(`${browseId}:${params ?? ""}`)) {
              categoryMap.set(`${browseId}:${params ?? ""}`, {
                id: browseId,
                params,
                name,
              });
            }
            continue;
          }

          if (categoriesOnly) continue;

          if (type === "MusicResponsiveListItem") {
            if (obj.item_type === "album") {
              const alb = mapTwoRowAlbum(obj);
              if (alb && !albumMap.has(alb.id)) albumMap.set(alb.id, alb);
            } else if (obj.item_type === "playlist") {
              const pl = mapTwoRowPlaylist(obj);
              if (pl && !chartMap.has(pl.id)) chartMap.set(pl.id, pl);
            } else if (obj.item_type === "artist") {
              const id = typeof obj.id === "string" ? obj.id : "";
              const name = readText(obj.title) || readText(obj.name);
              if (id && name && !artistMap.has(id)) {
                artistMap.set(id, {
                  id,
                  name,
                  image: readThumbnail(obj.thumbnail),
                });
              }
            } else if (obj.item_type !== "video") {
              const tr = mapResponsiveTrack(obj);
              if (isCleanTrendingSong(tr, obj.item_type) && !songMap.has(tr.id)) {
                songMap.set(tr.id, tr);
              }
            }
            continue;
          }

          if (type === "MusicTwoRowItem") {
            if (obj.item_type === "album") {
              const alb = mapTwoRowAlbum(obj);
              if (alb && !albumMap.has(alb.id)) albumMap.set(alb.id, alb);
            } else if (obj.item_type === "playlist") {
              const pl = mapTwoRowPlaylist(obj);
              if (pl && !chartMap.has(pl.id)) chartMap.set(pl.id, pl);
            } else if (obj.item_type === "song") {
              const tr = mapResponsiveTrack(obj);
              if (isCleanTrendingSong(tr, obj.item_type) && !songMap.has(tr.id)) {
                songMap.set(tr.id, tr);
              }
            } else if (obj.item_type === "artist") {
              const id = typeof obj.id === "string" ? obj.id : "";
              const name = readText(obj.title);
              if (id && name && !artistMap.has(id)) {
                artistMap.set(id, {
                  id,
                  name,
                  image: readThumbnail(obj.thumbnail),
                });
              }
            }
          }
        }
      };

      if (
        exploreRes.status === "fulfilled" &&
        exploreRes.value &&
        Array.isArray(exploreRes.value.sections)
      ) {
        for (const sec of exploreRes.value.sections) {
          try {
            const contents = (sec as unknown as UnknownObj).contents;
            if (Array.isArray(contents)) processSectionItems(contents, true);
          } catch {
            // Isolate individual section parser errors
          }
        }
      }

      if (
        homeRes.status === "fulfilled" &&
        homeRes.value &&
        Array.isArray(homeRes.value.sections)
      ) {
        for (const sec of homeRes.value.sections) {
          try {
            const contents = (sec as unknown as UnknownObj).contents;
            if (Array.isArray(contents)) processSectionItems(contents, true);
          } catch {
            // Isolate home feed section parse errors
          }
        }
      }

      // On cloud IPs where getExplore/getHomeFeed return empty sections,
      // populate from live YouTube Music search queries with real IDs and artwork.
      const fallbackSearches: Promise<void>[] = [];
      const ingestSearchResult = (res: unknown) => {
        if (!res || typeof res !== "object") return;
        const obj = res as UnknownObj;
        const shelves: unknown[] = [];
        if (Array.isArray(obj.contents)) shelves.push(...obj.contents);
        for (const key of ["songs", "albums", "playlists", "artists"]) {
          if (obj[key]) shelves.push(obj[key]);
        }
        for (const shelf of shelves) {
          if (!shelf || typeof shelf !== "object") continue;
          const contents = (shelf as UnknownObj).contents;
          if (Array.isArray(contents)) processSectionItems(contents);
        }
      };

      // Always curate Top Charts, Trending Albums, Trending Artists, and Trending Songs from clean official searches
      fallbackSearches.push(
        yt.music
          .search("Top 50 India", { type: "song" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Top 50 Global", { type: "song" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Trending Hindi Songs", { type: "song" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Trending Punjabi Songs", { type: "song" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Top Bollywood Albums", { type: "album" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Popular Punjabi Albums", { type: "album" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Top Pop Albums", { type: "album" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Top 100 India", { type: "playlist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Bollywood Hitlist", { type: "playlist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Punjabi 101", { type: "playlist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Global Top 50", { type: "playlist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Arijit Singh", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Diljit Dosanjh", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Pritam", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Karan Aujla", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Shreya Ghoshal", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {}),
        yt.music
          .search("Anirudh Ravichander", { type: "artist" })
          .then(ingestSearchResult)
          .catch(() => {})
      );

      const ytAlbumFallback = async (
        title: string,
        artist: string
      ): Promise<DiscoverAlbum | null> => {
        try {
          const res = await yt.music.search(`${title} ${artist}`.trim(), {
            type: "album",
          });
          const obj = res as unknown as UnknownObj;
          const shelves = Array.isArray(obj.contents) ? obj.contents : [];
          for (const shelf of shelves) {
            const contents = (shelf as UnknownObj)?.contents;
            if (!Array.isArray(contents)) continue;
            for (const item of contents) {
              const alb = mapTwoRowAlbum(item);
              if (alb) return alb;
            }
          }
          return null;
        } catch {
          return null;
        }
      };

      const [saavnCharts, saavnAlbums] = await Promise.all([
        getDiscoverTopCharts().catch(() => [] as DiscoverPlaylist[]),
        getDiscoverTrendingAlbums(ytAlbumFallback).catch(
          () => [] as DiscoverAlbum[]
        ),
        fallbackSearches.length > 0
          ? Promise.allSettled(fallbackSearches)
          : Promise.resolve([]),
      ]);

      const artists = Array.from(artistMap.values()).slice(0, 12);

      const trendingSongs = await preferSaavnTracks(
        Array.from(songMap.values()).slice(0, 24)
      );

      return {
        trendingSongs,
        trendingAlbums:
          saavnAlbums.length > 0
            ? saavnAlbums
            : Array.from(albumMap.values()).slice(0, 18),
        topCharts:
          saavnCharts.length > 0
            ? saavnCharts
            : Array.from(chartMap.values()).slice(0, 18),
        trendingArtists: artists,
        categories: Array.from(categoryMap.values()).slice(0, 14),
      };
    }
  );

  return { ...data, stale };
}

export async function getDiscoverMood(
  browseId: string,
  params?: string
): Promise<{
  id: string;
  tracks: Track[];
  albums: DiscoverAlbum[];
  playlists: DiscoverPlaylist[];
}> {
  const { data } = await fetchCached(
    `ytm:mood:${browseId}:${params ?? ""}`,
    HOME_CACHE_TTL_MS,
    async () => {
      const yt = await getYtMusicClient();
      const res = await yt.actions.execute("/browse", {
        browseId,
        ...(params ? { params } : {}),
        client: "YTMUSIC",
        parse: true,
      });

      const tracks: Track[] = [];
      const albums: DiscoverAlbum[] = [];
      const playlists: DiscoverPlaylist[] = [];

      const memo = (res as unknown as UnknownObj).contents_memo as
        | Map<string, unknown[]>
        | undefined;
      if (memo && typeof memo.get === "function") {
        for (const raw of memo.get("MusicResponsiveListItem") ?? []) {
          const tr = mapResponsiveTrack(raw);
          if (tr) tracks.push(tr);
        }
        for (const raw of memo.get("MusicTwoRowItem") ?? []) {
          const obj = raw as UnknownObj;
          if (obj.item_type === "album") {
            const alb = mapTwoRowAlbum(obj);
            if (alb) albums.push(alb);
          } else {
            const pl = mapTwoRowPlaylist(obj);
            if (pl) playlists.push(pl);
          }
        }
      }

      // If mood page only returned playlists, hydrate tracks from its first playlist
      if (tracks.length === 0 && playlists[0]) {
        try {
          const firstPl = await getDiscoverPlaylist(playlists[0].id);
          tracks.push(...firstPl.tracks.slice(0, 20));
        } catch {
          // Ignore hydration failure
        }
      }

      return {
        id: browseId,
        tracks: tracks.slice(0, 24),
        albums: albums.slice(0, 12),
        playlists: playlists.slice(0, 14),
      };
    }
  );
  return data;
}

export async function getDiscoverArtist(artistId: string): Promise<{
  artist: DiscoverArtist;
  topTracks: Track[];
  albums: DiscoverAlbum[];
  singles: DiscoverAlbum[];
  relatedArtists: DiscoverArtist[];
}> {
  const { data } = await fetchCached(
    `ytm:artist:v2:${artistId}`,
    DETAIL_CACHE_TTL_MS,
    async () => {
      const yt = await getYtMusicClient();
      const raw = (await yt.music.getArtist(artistId)) as unknown as UnknownObj;
      const header = (raw.header ?? {}) as UnknownObj;
      const name = readText(header.title) || "Artist";
      const image = readThumbnail(header.thumbnail);

      const topTracks: Track[] = [];
      const albums: DiscoverAlbum[] = [];
      const singles: DiscoverAlbum[] = [];
      const relatedArtists: DiscoverArtist[] = [];

      const sections = Array.isArray(raw.sections) ? raw.sections : [];
      for (const sec of sections) {
        if (!sec || typeof sec !== "object") continue;
        const sObj = sec as UnknownObj;
        const secTitle = readText((sObj.header as UnknownObj | undefined)?.title).toLowerCase();
        const contents = Array.isArray(sObj.contents) ? sObj.contents : [];

        for (const item of contents) {
          if (!item || typeof item !== "object") continue;
          const obj = item as UnknownObj;
          if (obj.type === "MusicResponsiveListItem") {
            const tr = mapResponsiveTrack(obj, name);
            if (tr) topTracks.push(tr);
          } else if (obj.type === "MusicTwoRowItem") {
            if (secTitle.includes("single")) {
              const s = mapTwoRowAlbum(obj, name);
              if (s) singles.push(s);
            } else if (secTitle.includes("album")) {
              const alb = mapTwoRowAlbum(obj, name);
              if (alb) albums.push(alb);
            } else if (
              secTitle.includes("fan") ||
              obj.item_type === "artist"
            ) {
              const relId = typeof obj.id === "string" ? obj.id : "";
              const relName = readText(obj.title);
              if (relId && relName) {
                relatedArtists.push({
                  id: relId,
                  name: relName,
                  image: readThumbnail(obj.thumbnail),
                });
              }
            }
          }
        }
      }

      const resolvedTopTracks = await preferSaavnTracks(topTracks.slice(0, 20));

      return {
        artist: { id: artistId, name, image },
        topTracks: resolvedTopTracks,
        albums: albums.slice(0, 14),
        singles: singles.slice(0, 14),
        relatedArtists: relatedArtists.slice(0, 12),
      };
    }
  );
  return data;
}

export async function getDiscoverAlbum(
  albumId: string
): Promise<DiscoverCollectionDetail> {
  if (albumId.startsWith("saavn:")) {
    const rawId = albumId.slice("saavn:".length);
    const { data } = await fetchCached(
      `ytm:album:v2:${albumId}`,
      DETAIL_CACHE_TTL_MS,
      async () => {
        const res = await fetch(
          `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&albumid=${encodeURIComponent(
            rawId
          )}`,
          {
            headers: {
              "User-Agent": "Mozilla/5.0",
              Accept: "application/json",
              Referer: "https://www.jiosaavn.com/",
            },
            signal: AbortSignal.timeout(8_000),
            cache: "no-store",
          }
        );
        if (!res.ok) throw new Error("Failed to load Saavn album");
        const json = (await res.json()) as {
          title?: string;
          primary_artists?: string;
          image?: string;
          year?: string;
          songs?: Array<{
            id?: string;
            song?: string;
            title?: string;
            primary_artists?: string;
            singers?: string;
            album?: string;
            image?: string;
            duration?: string | number;
          }>;
        };
        const title = (json.title || "Album").trim();
        const image = (json.image || "").replace(
          /-(?:50x50|150x150)\./i,
          "-500x500."
        );
        const tracks: Track[] = (json.songs ?? [])
          .filter((s) => Boolean(s?.id))
          .map((s) => ({
            id: String(s.id),
            source: "saavn" as const,
            title: (s.song || s.title || "Untitled").trim(),
            artist: (s.primary_artists || s.singers || json.primary_artists || "Unknown Artist").trim(),
            album: (s.album || title).trim(),
            image: (s.image || image).replace(
              /-(?:50x50|150x150)\./i,
              "-500x500."
            ),
            duration: Number(s.duration) || 0,
          }));

        return {
          id: albumId,
          title,
          subtitle: json.primary_artists || "JioSaavn",
          image,
          year: json.year,
          type: "album" as const,
          tracks,
        };
      }
    );
    return data;
  }

  const { data } = await fetchCached(
    `ytm:album:v2:${albumId}`,
    DETAIL_CACHE_TTL_MS,
    async () => {
      const yt = await getYtMusicClient();
      const raw = (await yt.music.getAlbum(albumId)) as unknown as UnknownObj;
      const header = (raw.header ?? {}) as UnknownObj;
      const title = readText(header.title) || "Album";
      const subtitle =
        readText(header.subtitle) ||
        readText(header.strapline_text_one) ||
        "YouTube Music";
      const image = readThumbnail(header.thumbnail);
      const year = header.year ? String(header.year) : undefined;

      const contents = Array.isArray(raw.contents) ? raw.contents : [];
      const rawTracks = contents
        .map((c) => mapResponsiveTrack(c, title))
        .filter((t): t is Track => t !== null);
      const tracks = await preferSaavnTracks(rawTracks);

      return {
        id: albumId,
        title,
        subtitle,
        image,
        year,
        type: "album" as const,
        tracks,
      };
    }
  );
  return data;
}

export async function getDiscoverPlaylist(
  playlistId: string
): Promise<DiscoverCollectionDetail> {
  if (playlistId.startsWith("saavn:")) {
    const rawId = playlistId.slice("saavn:".length);
    const { data } = await fetchCached(
      `ytm:playlist:v2:${playlistId}`,
      DETAIL_CACHE_TTL_MS,
      async () => {
        const detail = await fetchJioSaavnPlaylistDetailById(rawId, 50);
        if (!detail) throw new Error("Failed to load JioSaavn playlist");
        return {
          ...detail,
          type: "playlist" as const,
        };
      }
    );
    return data;
  }

  if (playlistId.startsWith("spotify:")) {
    const rawId = playlistId.slice("spotify:".length);
    const { data } = await fetchCached(
      `ytm:playlist:v2:${playlistId}`,
      DETAIL_CACHE_TTL_MS,
      async () => {
        const detail = await resolveSpotifyPlaylistWithFallback(rawId);
        return {
          ...detail,
          type: "playlist" as const,
        };
      }
    );
    return data;
  }

  const { data } = await fetchCached(
    `ytm:playlist:v2:${playlistId}`,
    DETAIL_CACHE_TTL_MS,
    async () => {
      const yt = await getYtMusicClient();
      const normalizedId = playlistId.startsWith("VL")
        ? playlistId.slice(2)
        : playlistId;
      const raw = (await yt.music.getPlaylist(
        normalizedId
      )) as unknown as UnknownObj;
      const header = (raw.header ?? {}) as UnknownObj;
      const title = readText(header.title) || "Chart Playlist";
      const subtitle =
        readText(header.subtitle) ||
        readText(header.description) ||
        "YouTube Music";
      const image = readThumbnail(header.thumbnail);

      const contents = Array.isArray(raw.contents) ? raw.contents : [];
      const rawTracks = contents
        .map((c) => mapResponsiveTrack(c, title))
        .filter((t): t is Track => t !== null)
        .slice(0, 50);
      const tracks = await preferSaavnTracks(rawTracks);

      return {
        id: normalizedId,
        title,
        subtitle,
        image,
        type: "playlist" as const,
        tracks,
      };
    }
  );
  return data;
}
