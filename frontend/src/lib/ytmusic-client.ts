import type { Innertube } from "youtubei.js";
import type { DiscoverAlbum, DiscoverArtist, Track } from "./types.ts";

type MusicItem = {
  id?: string;
  video_id?: string;
  title?: unknown;
  author?: unknown;
  artists?: { name?: string }[];
  authors?: { name?: string }[];
  album?: { name?: string };
  duration?: { seconds?: number };
  thumbnail?: unknown;
  flex_columns?: { title?: unknown }[];
};

let clientPromise: Promise<Innertube> | null = null;

function getClient(): Promise<Innertube> {
  // Loaded on demand: browser code imports music-providers.ts for its helpers
  // and must not pull this large server-side library into the page bundle.
  clientPromise ??= import("youtubei.js")
    .then(({ Innertube }) =>
      Innertube.create({
        location: "IN",
        lang: "en",
        retrieve_player: false,
        generate_session_locally: true,
      })
    )
    .catch((err) => {
      clientPromise = null;
      throw err;
    });
  return clientPromise;
}

function toText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  const text = (value as { text?: unknown } | undefined)?.text;
  return typeof text === "string" ? text.trim() : "";
}

function toImage(value: unknown, videoId: string): string {
  const list = (
    Array.isArray(value)
      ? value
      : (value as { contents?: unknown[] } | undefined)?.contents ?? []
  ) as { url?: string; width?: number }[];
  const largest = [...list].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  return largest?.url || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");
}

export function mapYtMusicItem(raw: unknown): Track | null {
  const item = raw as MusicItem;
  const id = item?.video_id ?? item?.id;
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
  const people = item.artists?.length ? item.artists : item.authors ?? [];
  return {
    id,
    source: "youtube",
    title: toText(item.title) || "Untitled",
    artist:
      people.map((p) => p.name).filter(Boolean).join(", ") ||
      toText(item.author) ||
      // Artists without a linked channel only appear in the "Artist • Album • 3:22" column.
      toText(item.flex_columns?.[1]?.title).split("•")[0].trim() ||
      "YouTube",
    album: item.album?.name || "YouTube",
    image: toImage(item.thumbnail, id),
    duration: item.duration?.seconds ?? 0,
  };
}

type SearchItem = MusicItem & { name?: string; year?: string | number };

export function mapArtist(raw: unknown): DiscoverArtist | null {
  const item = raw as SearchItem;
  const name = toText(item?.name) || toText(item?.title);
  if (!item?.id || !name) return null;
  return { id: item.id, name, image: toImage(item.thumbnail, "") };
}

export function mapAlbum(raw: unknown): DiscoverAlbum | null {
  const item = raw as SearchItem;
  const title = toText(item?.title);
  if (!item?.id || !title) return null;
  const artist = (item.author as { name?: string } | undefined)?.name ?? "";
  return {
    id: item.id,
    title,
    subtitle: artist,
    image: toImage(item.thumbnail, ""),
    year: item.year ? String(item.year) : undefined,
    source: "saavn",
  };
}

function mapItems(items: Iterable<unknown> | undefined): Track[] {
  return Array.from(items ?? [])
    .map(mapYtMusicItem)
    .filter((t): t is Track => t !== null);
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("YouTube Music request timed out")),
          ms
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Direct YouTube Music access. An object so tests can stub it without network. */
export const ytMusic = {
  search(
    query: string,
    filter: "music_songs" | "videos",
    timeoutMs = 3000
  ): Promise<Track[]> {
    return withTimeout(
      getClient().then(async (yt) => {
        const videos = filter === "videos";
        const res = await yt.music.search(query, {
          type: videos ? "video" : "song",
        });
        const shelf = videos ? res.videos : res.songs;
        return mapItems(shelf?.contents).slice(0, 20);
      }),
      timeoutMs
    );
  },

  /** The artist with exactly this name, if there is one. */
  findArtist(name: string, timeoutMs = 6000): Promise<DiscoverArtist | null> {
    return withTimeout(
      getClient().then(async (yt) => {
        const found = await yt.music.search(name, { type: "artist" });
        const artist = mapArtist(Array.from<unknown>(found.artists?.contents ?? [])[0]);
        return artist && artist.name.toLowerCase() === name.toLowerCase() ? artist : null;
      }),
      timeoutMs
    );
  },

  /** Artists and albums for a search. Their ids open the artist and album pages. */
  artistsAndAlbums(
    query: string,
    timeoutMs = 6000
  ): Promise<{ artists: DiscoverArtist[]; albums: DiscoverAlbum[] }> {
    return withTimeout(
      getClient().then(async (yt) => {
        const [artists, albums] = await Promise.all([
          yt.music.search(query, { type: "artist" }),
          yt.music.search(query, { type: "album" }),
        ]);
        return {
          artists: Array.from<unknown>(artists.artists?.contents ?? [])
            .map(mapArtist)
            .filter((a): a is DiscoverArtist => a !== null)
            .slice(0, 6),
          albums: Array.from<unknown>(albums.albums?.contents ?? [])
            .map(mapAlbum)
            .filter((a): a is DiscoverAlbum => a !== null)
            .slice(0, 12),
        };
      }),
      timeoutMs
    );
  },

  related(videoId: string, timeoutMs = 6000): Promise<Track[]> {
    return withTimeout(
      getClient().then(async (yt) => {
        const panel = await yt.music.getUpNext(videoId, true);
        return mapItems(panel.contents)
          .filter((t) => t.id !== videoId)
          .slice(0, 15);
      }),
      timeoutMs
    );
  },
};
