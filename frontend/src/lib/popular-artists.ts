import { getTrendingCharts, type TrendingTab } from "./trending-charts.ts";
import type { DiscoverArtist, Track } from "./types.ts";
import { ytMusic } from "./ytmusic-client.ts";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const BATCH_SIZE = 4;
const cache = new Map<TrendingTab, { expiresAt: number; artists: DiscoverArtist[] }>();

/** Names in a chart by how many of its songs they are on. Earlier songs win ties. */
export function chartArtistNames(tracks: Track[], count: number): string[] {
  const songs = new Map<string, number>();
  for (const track of tracks) {
    for (const name of new Set(track.artist.split(",").map((n) => n.trim()))) {
      if (name && name !== "YouTube") songs.set(name, (songs.get(name) ?? 0) + 1);
    }
  }
  return [...songs.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([name]) => name);
}

/** The artists behind a chart, with photos and ids that open their pages. */
export async function getPopularArtists(tab: TrendingTab): Promise<DiscoverArtist[]> {
  const cached = cache.get(tab);
  if (cached && Date.now() < cached.expiresAt) return cached.artists;
  const { tracks } = await getTrendingCharts(tab);
  const names = chartArtistNames(tracks, 16);
  const artists: DiscoverArtist[] = [];
  let missed = 0;
  // A few at a time: YouTube Music slows down or drops requests sent all at once
  for (let i = 0; i < names.length && artists.length < 12; i += BATCH_SIZE) {
    const batch = await Promise.allSettled(names.slice(i, i + BATCH_SIZE).map((name) => ytMusic.findArtist(name)));
    for (const result of batch) {
      if (result.status === "rejected") missed += 1;
      else if (result.value?.image) artists.push(result.value);
    }
  }
  if (artists.length > 0) {
    // Try again soon if some lookups failed, rather than keeping a short list all day
    cache.set(tab, { expiresAt: Date.now() + (missed > 2 ? RETRY_MS : CACHE_TTL_MS), artists });
  }
  return artists;
}
