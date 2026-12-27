import { uniqueSongs } from "./search-results.ts";
import type { Track } from "./types.ts";

export interface PlaylistSummary {
  id: string | number;
  name: string;
  createdAt: number;
  folderId?: string;
  excludeFromTaste?: boolean;
  /** Null while a cloud playlist's songs haven't reached this device. */
  count: number | null;
  images: string[];
  /** Every song in it plays without a connection. */
  downloaded: boolean;
}

export interface SavedGroup {
  key: string;
  title: string;
  subtitle: string;
  image: string;
  tracks: Track[];
}

export function summarizePlaylist(
  playlist: { id: string | number; name: string; createdAt?: number; folderId?: string; excludeFromTaste?: boolean },
  tracks: Track[] | null,
  offlineIds: Set<string>
): PlaylistSummary {
  return {
    id: playlist.id,
    name: playlist.name,
    createdAt: playlist.createdAt ?? 0,
    folderId: playlist.folderId,
    excludeFromTaste: playlist.excludeFromTaste,
    count: tracks?.length ?? null,
    images: [...new Set((tracks ?? []).map((t) => t.image).filter(Boolean))].slice(0, 4),
    downloaded: Boolean(tracks?.length) && tracks!.every((t) => offlineIds.has(t.id)),
  };
}

const songCount = (count: number) => `${count} ${count === 1 ? "song" : "songs"}`;

function group(tracks: Track[], nameOf: (track: Track) => { key: string; title: string; by: string } | null) {
  const groups = new Map<string, { title: string; by: string; tracks: Track[] }>();
  for (const track of tracks) {
    const name = nameOf(track);
    if (!name) continue;
    const existing = groups.get(name.key);
    if (existing) existing.tracks.push(track);
    else groups.set(name.key, { title: name.title, by: name.by, tracks: [track] });
  }
  return [...groups.entries()]
    .map(([key, { title, by, tracks: songs }]) => ({ key, title, by, tracks: songs, image: songs.find((t) => t.image)?.image ?? "" }))
    .sort((a, b) => b.tracks.length - a.tracks.length || a.title.localeCompare(b.title));
}

const primaryArtist = (track: Track) => track.artist.split(",")[0].trim();

/** Saved songs by album, the ones with most songs first. */
export function savedAlbums(tracks: Track[]): SavedGroup[] {
  return group(uniqueSongs(tracks), (track) => {
    const title = track.album?.trim();
    // YouTube songs without an album carry the provider's name instead
    if (!title || title === "YouTube") return null;
    return { key: title.toLowerCase(), title, by: primaryArtist(track) };
  }).map(({ by, ...album }) => ({ ...album, subtitle: by }));
}

/** Saved songs by main artist, the ones with most songs first. */
export function savedArtists(tracks: Track[]): SavedGroup[] {
  return group(uniqueSongs(tracks), (track) => {
    const title = primaryArtist(track);
    return title && title !== "YouTube" ? { key: title.toLowerCase(), title, by: "" } : null;
  }).map((artist) => ({
    key: artist.key,
    title: artist.title,
    image: artist.image,
    tracks: artist.tracks,
    subtitle: songCount(artist.tracks.length),
  }));
}
