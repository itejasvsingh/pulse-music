import { isExactTrackMatch } from "./matcher.ts";
import { getSaavnStream, searchSaavn } from "./music-providers.ts";
import type { Track } from "./types.ts";

type Song = Pick<Track, "title" | "artist" | "duration">;

const NOISE = /\s*[([][^)\]]*(?:official|video|audio|lyrics?|visuali[sz]er|remaster(?:ed)?|4k|hd)[^)\]]*[)\]]/gi;
const GUESTS = /\s*[([]?\b(?:ft|feat|featuring)\b\.?.*$/i;

const bare = (title: string) => title.replace(NOISE, "").replace(GUESTS, "").trim();

/** What a YouTube title may mean: "Ed Sheeran - Shape of You (Official Video)" names the artist first. */
export function readYouTubeTitle({ title, artist, duration }: Song): Song[] {
  const clean = bare(title);
  const channel = artist.replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  const songs = [{ title: clean, artist: channel, duration }];
  const split = /^(.+?)\s+[-–—]\s+(.+)$/.exec(clean);
  // A video is often longer or shorter than the song, so its length says little
  if (split) songs.push({ title: split[2].trim(), artist: split[1].trim(), duration: 0 });
  return songs;
}

async function askYouTube(id: string): Promise<Song | null> {
  const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return null;
  const { title, author_name } = (await res.json()) as { title?: string; author_name?: string };
  return title && author_name ? { title, artist: author_name, duration: 0 } : null;
}

/**
 * The same song from Saavn, for when YouTube won't give up its sound. Only for an exact title by the
 * same artist: a remix or sped-up version must not turn into the original.
 */
export async function findSongForYouTube(id: string, known: Song | null): Promise<string | null> {
  const song = known ?? (await askYouTube(id));
  if (!song?.title) return null;
  for (const wanted of readYouTubeTitle(song)) {
    const found = await searchSaavn(`${wanted.title} ${wanted.artist}`, 6);
    const match = found.find((candidate) => isExactTrackMatch({ ...candidate, title: bare(candidate.title) }, wanted));
    if (match) return getSaavnStream(match.id);
  }
  return null;
}
