import { uniqueSongs } from "./search-results.ts";
import type { DiscoverArtist, ListeningStatsSummary, Track } from "./types.ts";

/** What someone chose when they first opened Pulse. Changeable in Settings. */
export interface TastePreferences {
  languages: string[];
  artists: DiscoverArtist[];
}

export interface Mix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

const STORAGE_KEY = "pulse_taste";

export function readTaste(): TastePreferences | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return saved && Array.isArray(saved.languages) && Array.isArray(saved.artists) ? saved : null;
  } catch {
    return null;
  }
}

export function saveTaste(taste: TastePreferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(taste));
  } catch {
    // Private browsing: the choice lasts until the page closes
  }
}

/** Songs to find similar ones for: most played first, then likes, one per artist. */
export function mixSeeds(stats: ListeningStatsSummary, likes: Track[], recent: Track[], count = 3): Track[] {
  const seen = new Set<string>();
  return [
    ...stats.monthlyTopTracks.map((t) => t.track),
    ...stats.allTimeTopTracks.map((t) => t.track),
    ...likes,
    ...recent,
  ]
    .filter((track) => {
      const artist = track.artist.split(",")[0].trim().toLowerCase();
      if (!artist || seen.has(artist)) return false;
      seen.add(artist);
      return true;
    })
    .slice(0, count);
}

/** Takes from each list in turn, so no single artist fills the start of a mix. */
export function interleave(lists: Track[][]): Track[] {
  const mixed: Track[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((list) => list.length)); i++) {
    for (const list of lists) if (list[i]) mixed.push(list[i]);
  }
  return uniqueSongs(mixed);
}

const names = (tracks: Track[]) =>
  [...new Set(tracks.map((t) => t.artist.split(",")[0].trim()))].slice(0, 2).join(", ");

/**
 * Builds the "Made for you" row. `similar` holds songs like each seed, in the same order.
 * A mix too short to be worth opening is left out.
 */
export function buildMixes(
  seeds: Track[],
  similar: Track[][],
  stats: ListeningStatsSummary,
  knownIds: Set<string>
): Mix[] {
  const pool = interleave(similar);
  const fresh = pool.filter((track) => !knownIds.has(track.id));
  const mixes: Mix[] = [
    { id: "daily", title: "Daily mix", subtitle: names(seeds), tracks: interleave([seeds, ...similar]).slice(0, 40) },
    { id: "repeat", title: "On repeat", subtitle: "Songs you play most", tracks: stats.onRepeatTracks },
    { id: "new", title: "New to you", subtitle: "Based on what you play", tracks: fresh.slice(0, 30) },
    ...seeds.map((seed, i) => ({
      id: `like-${seed.id}`,
      title: `${seed.artist.split(",")[0].trim()} mix`,
      subtitle: `Songs like ${seed.title}`,
      tracks: uniqueSongs([seed, ...(similar[i] ?? [])]),
    })),
  ];
  return mixes.filter((mix) => mix.tracks.length >= 5);
}
