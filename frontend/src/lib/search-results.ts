import { normalizeTrackText } from "./matcher.ts";
import type { DiscoverAlbum, DiscoverArtist, Track } from "./types.ts";

// normalizeTrackText keeps only Latin letters, which would make every Hindi title equal
const plain = (text: string) => normalizeTrackText(text) || text.trim().toLowerCase();

/** "Tu Mil Jaaye (From "KING")" and "Tu Mil Jaaye" are the same song. */
function songKey(track: Track): string {
  const title = track.title.replace(/[([]\s*from\b[^)\]]*[)\]]/gi, "").split("|")[0];
  return plain(title);
}

function sharesArtist(a: Track, b: Track): boolean {
  const names = new Set(plain(a.artist).split(" ").filter((word) => word.length > 2));
  return plain(b.artist).split(" ").some((word) => names.has(word));
}

/** Drops repeats of a song from other albums or providers, keeping the first. */
export function uniqueSongs(tracks: Track[]): Track[] {
  const kept = new Map<string, Track[]>();
  return tracks.filter((track) => {
    const key = songKey(track);
    const same = kept.get(key) ?? [];
    const repeat = same.some(
      (other) =>
        other.id === track.id ||
        (sharesArtist(other, track) &&
          (!other.duration || !track.duration || Math.abs(other.duration - track.duration) <= 12))
    );
    if (!repeat) kept.set(key, [...same, track]);
    return !repeat;
  });
}

/** The artist the search is for, if it is a search for an artist. */
export function matchingArtist(query: string, artists: DiscoverArtist[]): DiscoverArtist | null {
  const wanted = plain(query);
  return (
    artists.find((artist) => plain(artist.name) === wanted) ??
    artists.slice(0, 1).find((artist) => wanted.length >= 4 && plain(artist.name).startsWith(wanted)) ??
    null
  );
}

/**
 * The artist from the songs found, when the search is for one. Known as soon as the songs are,
 * while matchingArtist has to wait for a second request.
 */
export function artistFromSongs(query: string, songs: Track[]): { name: string; image: string } | null {
  const wanted = plain(query);
  const nameIn = (song: Track) => song.artist.split(",").find((name) => plain(name) === wanted)?.trim();
  const theirs = songs.filter(nameIn);
  return theirs.length >= 3 ? { name: nameIn(theirs[0])!, image: theirs[0].image } : null;
}

/** Albums by the artist searched for, or whose title matches the search. */
export function matchingAlbums(
  query: string,
  artist: DiscoverArtist | null,
  albums: DiscoverAlbum[]
): DiscoverAlbum[] {
  if (artist) return albums.filter((album) => plain(album.subtitle) === plain(artist.name));
  const wanted = plain(query);
  return albums.filter((album) => plain(album.title).includes(wanted));
}
